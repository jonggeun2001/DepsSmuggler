import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { MAVEN_CENTRAL_URL, normalizeMavenRepositoryUrl } from '../../utils/maven-repositories';
import { QueryRequestError, toQueryFailure } from '../../utils/query-error';
import { getMavenRepositories, tryMavenRepositories } from '../shared/maven-repositories';
import * as path from 'path';
import axios, { AxiosInstance } from 'axios';
import * as fs from 'fs-extra';
import {
  IDownloader,
  PackageInfo,
  PackageMetadata,
  DownloadProgressEvent,
} from '../../types';
import logger from '../../utils/logger';
import { verifyFileChecksum } from '../shared/integrity/checksum';
import { isNativeArtifact } from '../shared/maven-utils';
import { sanitizePath } from '../shared/path-utils';
import { sortByRelevance } from '../shared/search-utils';
import { BaseLanguageDownloader } from './lang-shared/base-language-downloader';
import { waitForDownloadResume, type DownloadControlOptions } from '../shared/download-control';

export interface MavenDownloadOptions extends DownloadControlOptions {
  repositoryUrl?: string;
  targetOS?: string;
  targetArchitecture?: string;
}

// Maven Central Search API 응답 타입
interface MavenSearchResponse {
  responseHeader?: { status: number };
  response: {
    numFound: number;
    docs: MavenArtifact[];
  };
}

interface MavenArtifact {
  id: string;
  g: string; // groupId
  a: string; // artifactId
  v?: string; // version
  p?: string; // packaging (jar, war, pom, etc.)
  timestamp?: number;
  ec?: string[]; // extensions/classifiers
  latestVersion?: string;
  repositoryId?: string;
}

type ParsedMavenQuery =
  | { type: 'keyword'; keyword: string }
  | { type: 'coordinates'; groupId: string; artifactId: string };

function canTryNextSearchApi(error: unknown): boolean {
  const { code, status } = toQueryFailure(error);
  return (
    code === 'TIMEOUT' ||
    code === 'NETWORK' ||
    code === 'INVALID_RESPONSE' ||
    status === 403 ||
    status === 404 ||
    status === 408 ||
    (status !== undefined && status >= 500)
  );
}

const mavenVersionCollator = new Intl.Collator('en', { numeric: true });

function splitMavenVersion(version: string) {
  const base = version.match(/^\d+(?:\.\d+)*/)?.[0] ?? '';
  return {
    numbers: base ? base.split('.') : [],
    qualifiers: version.slice(base.length).toLowerCase().match(/\d+|[^\d._-]+/g) ?? [],
  };
}

// 정식판을 기준으로 사전 출시판은 음수, 서비스 팩과 후속 빌드는 양수로 비교한다.
function mavenPartOrder(part: string): number {
  if (/^0+$/.test(part) || /^(?:release|final|ga)$/.test(part)) return 0;
  if (/^\d+$/.test(part)) return 3;
  if (/^(?:alpha|a)$/.test(part)) return -5;
  if (/^(?:beta|b)$/.test(part)) return -4;
  if (/^(?:milestone|m|ea|preview)$/.test(part)) return -3;
  if (/^(?:rc|cr)$/.test(part)) return -2;
  if (part === 'snapshot') return -1;
  if (part === 'sp') return 1;
  return 2;
}

// 아티팩트 타입
type ArtifactType =
  | 'jar'           // 기본 JAR
  | 'pom'           // POM only (BOM, parent)
  | 'war'           // 웹 애플리케이션
  | 'ear'           // 엔터프라이즈 애플리케이션
  | 'ejb'           // EJB (JAR로 다운로드)
  | 'maven-plugin'  // Maven 플러그인 (JAR로 다운로드)
  | 'bundle'        // OSGi 번들 (JAR로 다운로드)
  | 'rar'           // 리소스 어댑터
  | 'aar'           // Android 라이브러리
  | 'hpi'           // Jenkins 플러그인
  | 'test-jar'      // 테스트 JAR (classifier)
  | 'sources'       // 소스 JAR (classifier)
  | 'javadoc';      // Javadoc JAR (classifier)

/** 타입별 실제 확장자 매핑 */
const TYPE_EXTENSION_MAP: Record<ArtifactType, string> = {
  'jar': '.jar',
  'pom': '.pom',
  'war': '.war',
  'ear': '.ear',
  'ejb': '.jar',           // EJB는 JAR 확장자
  'maven-plugin': '.jar',  // 플러그인도 JAR 확장자
  'bundle': '.jar',        // OSGi 번들도 JAR 확장자
  'rar': '.rar',
  'aar': '.aar',
  'hpi': '.hpi',
  'test-jar': '.jar',      // classifier로 구분
  'sources': '.jar',       // classifier로 구분
  'javadoc': '.jar',       // classifier로 구분
};

/** Classifier 매핑 (타입별 기본 classifier) */
const TYPE_CLASSIFIER_MAP: Partial<Record<ArtifactType, string>> = {
  'test-jar': 'tests',
  'sources': 'sources',
  'javadoc': 'javadoc',
};

/** 유효한 ArtifactType 목록 */
const VALID_ARTIFACT_TYPES: ArtifactType[] = [
  'jar', 'pom', 'war', 'ear', 'ejb', 'maven-plugin',
  'bundle', 'rar', 'aar', 'hpi', 'test-jar', 'sources', 'javadoc'
];

export class MavenDownloader extends BaseLanguageDownloader implements IDownloader {
  readonly type = 'maven' as const;
  private client: AxiosInstance;
  private readonly searchUrl = 'https://search.maven.org/solrsearch/select';
  private readonly secondarySearchUrl = 'https://central.sonatype.com/solrsearch/select';
  private readonly repoUrl = MAVEN_CENTRAL_URL;

  constructor() {
    super();
    this.client = axios.create({
      timeout: 30000,
      headers: {
        Accept: 'application/json',
      },
    });
  }

  async searchPackages(query: string, repositoryUrl?: string): Promise<PackageInfo[]> {
    const repository = normalizeMavenRepositoryUrl(repositoryUrl ?? this.repoUrl);
    const central = repository === MAVEN_CENTRAL_URL;
    const parsed = this.parseMavenQuery(query);
    const validCoordinates =
      parsed.type === 'coordinates' &&
      /^[\w-]+(?:\.[\w-]+)*$/.test(parsed.groupId) &&
      /^[\w.+-]+$/.test(parsed.artifactId) &&
      parsed.artifactId !== '.' &&
      parsed.artifactId !== '..';
    if (!central && !validCoordinates) {
      throw new Error('외부 Maven 저장소는 groupId:artifactId 형식으로 검색하세요.');
    }

    try {
      if (parsed.type === 'coordinates') {
        if (!validCoordinates) return [];
        const { groupId, artifactId } = parsed;
        const name = `${groupId}:${artifactId}`;
        const versions = await this.getVersions(name, repository);
        return (central ? versions : versions.slice(0, 1)).map((version) => ({
          type: 'maven',
          name,
          version,
          metadata: { groupId, artifactId },
        }));
      }

      if (!parsed.keyword) return [];
      return await this.searchKeywords(parsed.keyword);
    } catch (error) {
      if (error instanceof QueryRequestError) throw error;
      const failure = toQueryFailure(error);
      logger.error('Maven 아티팩트 검색 실패', { query, failure });
      throw Object.assign(new QueryRequestError(failure.code, failure.status), {
        message: `Maven 검색 실패: ${query}\n${failure.message}`,
        cause: error,
      });
    }
  }

  /**
   * 쿼리 형식 파싱 (coordinates vs keyword)
   */
  private parseMavenQuery(query: string): ParsedMavenQuery {
    // "org.springframework.boot:spring-boot" 형식 감지
    if (query.includes(':')) {
      const parts = query.split(':');
      if (parts.length >= 2) {
        return {
          type: 'coordinates',
          groupId: parts[0].trim(),
          artifactId: parts[1].trim(),
        };
      }
    }

    return {
      type: 'keyword',
      keyword: query.trim(),
    };
  }

  private async searchKeywords(keyword: string): Promise<PackageInfo[]> {
    const limit = 20;
    const search = (url: string, q: string, timeout: number) =>
      this.fetchSearchPage(url, { q, rows: limit }, timeout, (doc) => {
        const version = doc.latestVersion ?? doc.v;
        if (
          typeof doc.g !== 'string' ||
          !doc.g.trim() ||
          typeof doc.a !== 'string' ||
          !doc.a.trim() ||
          typeof version !== 'string' ||
          !version.trim()
        ) {
          throw new QueryRequestError('INVALID_RESPONSE');
        }
        return {
          type: 'maven' as const,
          name: `${doc.g}:${doc.a}`,
          version,
          metadata: { groupId: doc.g, artifactId: doc.a },
        };
      });

    // 첫 요청에서 인증서 오류나 요청 제한이 발생하면 두 번째 요청을 보내지 않는다.
    const first = await search(this.searchUrl, keyword, 3000).catch((error: unknown) => {
      if (axios.isCancel(error) || !canTryNextSearchApi(error)) throw error;
      return undefined;
    });

    // 두 색인의 등록 시점과 단어 분리 방식이 달라 성공한 첫 페이지도 보완한다.
    const compoundName = /^\w[\w.-]*$/.test(keyword) && /[-_]/.test(keyword);
    const query = compoundName ? `a:${keyword}*` : keyword;
    const timeout = first?.length ? 3000 : 10000;
    const second = await search(this.secondarySearchUrl, query, timeout).catch((error: unknown) => {
      if (axios.isCancel(error) || !first?.length) throw error;
      return [];
    });

    const unique = new Map<string, (typeof second)[number]>();
    for (const pkg of [...(first ?? []), ...second]) {
      const previous = unique.get(pkg.name);
      if (!previous || this.compareVersions(pkg.version, previous.version) > 0) {
        unique.set(pkg.name, pkg);
      }
    }
    return sortByRelevance([...unique.values()], keyword, 'maven').slice(0, limit);
  }

  private async fetchSearchPage<T>(
    url: string,
    params: { q: string; rows: number; core?: 'gav' },
    timeout: number,
    parse: (doc: MavenArtifact) => T
  ): Promise<T[]> {
    const { data } = await this.client.get<MavenSearchResponse>(url, {
      params: { ...params, wt: 'json' },
      timeout,
    });
    const docs = data?.response?.docs;
    const count = data?.response?.numFound;
    // 항상 첫 페이지를 요청하므로 총 건수가 양수이면 문서가 있어야 한다.
    if (
      (data?.responseHeader && data.responseHeader.status !== 0) ||
      !Array.isArray(docs) ||
      !Number.isSafeInteger(count) ||
      count < docs.length ||
      (count > 0 && docs.length === 0)
    ) {
      throw new QueryRequestError('INVALID_RESPONSE');
    }
    return docs.map((doc) => {
      if (!doc || typeof doc !== 'object') throw new QueryRequestError('INVALID_RESPONSE');
      return parse(doc);
    });
  }

  /**
   * 아티팩트 버전 목록 조회
   */
  async getVersions(packageName: string, repositoryUrl?: string): Promise<string[]> {
    const selectedRepository = normalizeMavenRepositoryUrl(repositoryUrl ?? this.repoUrl);
    const [groupId, artifactId] = packageName.split(':');
    try {
      return await this.getVersionsFromMetadata(groupId, artifactId, selectedRepository);
    } catch (error) {
      if (selectedRepository !== MAVEN_CENTRAL_URL || !canTryNextSearchApi(error)) throw error;
      return this.getVersionsFromSearchApi(groupId, artifactId);
    }
  }

  /**
   * maven-metadata.xml에서 버전 목록 조회
   */
  private async getVersionsFromMetadata(groupId: string, artifactId: string, repoUrl = this.repoUrl): Promise<string[]> {
    const groupPath = groupId.replace(/\./g, '/');
    const metadataUrl = `${repoUrl}/${groupPath}/${artifactId}/maven-metadata.xml`;

    const response = await this.client.get<string>(metadataUrl, {
      responseType: 'text' as const,
      timeout: 10000,
    });

    const versions = this.parseMetadataXml(response.data, groupId, artifactId);

    // 버전 정렬 (최신순)
    return versions.sort((a, b) => this.compareVersions(b, a));
  }

  /**
   * maven-metadata.xml 파싱
   */
  private parseMetadataXml(xml: string, groupId: string, artifactId: string): string[] {
    if (typeof xml !== 'string' || XMLValidator.validate(xml) !== true) {
      throw new QueryRequestError('INVALID_RESPONSE');
    }
    const { metadata } = new XMLParser({ parseTagValue: false, processEntities: false }).parse(xml);
    if (metadata === '') return [];
    if (
      !metadata ||
      typeof metadata !== 'object' ||
      Array.isArray(metadata) ||
      (metadata.groupId !== undefined && metadata.groupId !== groupId) ||
      (metadata.artifactId !== undefined && metadata.artifactId !== artifactId)
    ) {
      throw new QueryRequestError('INVALID_RESPONSE');
    }

    const list = metadata.versioning?.versions;
    if (list === '') return [];
    const values: unknown = list?.version;
    return (Array.isArray(values) ? values : [values]).map((version) => {
      if (typeof version !== 'string' || !version.trim()) {
        throw new QueryRequestError('INVALID_RESPONSE');
      }
      return version;
    });
  }

  /**
   * Search API에서 버전 목록 조회 (폴백용)
   */
  private async getVersionsFromSearchApi(groupId: string, artifactId: string): Promise<string[]> {
    const versions = await tryMavenRepositories(
      [this.searchUrl, this.secondarySearchUrl],
      (url) =>
        this.fetchSearchPage(
          url,
          { q: `g:"${groupId}" AND a:"${artifactId}"`, core: 'gav', rows: 100 },
          url === this.searchUrl ? 3000 : 10000,
          (doc) => {
            if (
              doc.g !== groupId ||
              doc.a !== artifactId ||
              typeof doc.v !== 'string' ||
              !doc.v.trim()
            ) {
              throw new QueryRequestError('INVALID_RESPONSE');
            }
            return doc.v;
          }
        ),
      canTryNextSearchApi
    );

    // 버전 정렬 (최신순)
    return versions.sort((a, b) => this.compareVersions(b, a));
  }

  /**
   * 아티팩트 메타데이터 조회
   */
  async getPackageMetadata(name: string, version: string, repositoryUrl?: string): Promise<PackageInfo> {
    try {
      const [groupId, artifactId] = name.split(':');
      const repositories = await this.getRepositories(repositoryUrl);
      if (repositories.length > 1) {
        return tryMavenRepositories(repositories, async repoUrl => {
          const response = await this.client.get<string>(this.buildDownloadUrl(groupId, artifactId, version, 'pom', undefined, repoUrl));
          const pom = new XMLParser({ parseTagValue: false }).parse(response.data).project;
          if (!pom || typeof pom !== 'object') throw new QueryRequestError('INVALID_RESPONSE');
          const packaging = pom.packaging || 'jar';
          return { type: 'maven', name, version, metadata: {
            groupId, artifactId, packaging, mavenRepository: repositoryUrl,
            downloadUrl: this.buildDownloadUrl(groupId, artifactId, version, this.validateArtifactType(packaging), undefined, repoUrl),
          } };
        });
      }

      const response = await this.client.get<MavenSearchResponse>(this.searchUrl, {
        params: {
          q: `g:"${groupId}" AND a:"${artifactId}" AND v:"${version}"`,
          rows: 1,
          wt: 'json',
        },
      });

      const artifact = response.data.response.docs[0];
      const downloadUrl = this.buildDownloadUrl(groupId, artifactId, version, 'jar');
      const sha1Url = downloadUrl + '.sha1';

      // SHA-1 체크섬 조회
      let sha1: string | undefined;
      try {
        const sha1Response = await this.client.get<string>(sha1Url);
        sha1 = sha1Response.data.trim().split(' ')[0];
      } catch {
        // 체크섬 없을 수 있음
      }

      // packaging 타입 확인 (pom이면 JAR가 없는 POM-only 패키지)
      const packaging = artifact?.p || 'jar';

      const metadata: PackageMetadata = {
        groupId,
        artifactId,
        downloadUrl,
        checksum: sha1 ? { sha1 } : undefined,
        packaging, // 'jar', 'pom', 'war' 등
      };

      return {
        type: 'maven',
        name: `${groupId}:${artifactId}`,
        version: artifact?.v || version,
        metadata,
      };
    } catch (error) {
      logger.error('Maven 메타데이터 조회 실패', { name, version, error });
      throw error;
    }
  }

  /**
   * 아티팩트 다운로드
   */
  async downloadPackage(
    info: PackageInfo,
    destPath: string,
    onProgress?: (progress: DownloadProgressEvent) => void,
    options?: MavenDownloadOptions
  ): Promise<string> {
    const files = await this.downloadPackageFiles(info, destPath, onProgress, options);
    return files[0];
  }

  /** Download the primary artifact and its POM/checksums as one file set. */
  async downloadPackageFiles(
    info: PackageInfo,
    destPath: string,
    onProgress?: (progress: DownloadProgressEvent) => void,
    options?: MavenDownloadOptions
  ): Promise<string[]> {
    if (info.metadata?.mavenRepository !== undefined) {
      options = { ...options, repositoryUrl: normalizeMavenRepositoryUrl(info.metadata.mavenRepository) };
    }
    const groupId = (info.metadata?.groupId as string) || info.name.split(':')[0];
    const artifactId = (info.metadata?.artifactId as string) || info.name.split(':')[1];
    const classifier = info.metadata?.classifier as string | undefined;
    await waitForDownloadResume(options);

    // 네이티브 패키지이고 classifier가 없으면 경고만 표시 (자동 생성하지 않음)
    // 각 라이브러리마다 classifier 형식이 다르므로 (LWJGL: natives-linux, Netty: linux-x86_64)
    // 자동 생성 대신 UI에서 사용자가 직접 선택하도록 함
    if (!classifier && isNativeArtifact(groupId, artifactId)) {
      logger.warn('네이티브 패키지이지만 classifier가 지정되지 않음. 기본 JAR만 다운로드됩니다.', {
        groupId,
        artifactId,
        hint: 'UI에서 classifier를 선택하세요',
      });
    }

    // packaging 타입 확인 (pom이면 JAR가 없는 POM-only 패키지: BOM, parent POM 등)
    // getPackageMetadata에서는 packaging으로, resolver에서는 type으로 저장
    let packaging = (info.metadata?.packaging as string) || (info.metadata?.type as string);

    // packaging 타입이 없으면 POM 파일을 직접 조회하여 확인
    // (Search API는 BOM 같은 POM-only 패키지의 packaging 정보를 제대로 반환하지 않음)
    if (!packaging) {
      try {
        await waitForDownloadResume(options);
        const pomResponse = await tryMavenRepositories(await this.getRepositories(options?.repositoryUrl), repoUrl =>
          this.client.get<string>(this.buildDownloadUrl(groupId, artifactId, info.version, 'pom', undefined, repoUrl), { signal: options?.signal })
        );
        await waitForDownloadResume(options);
        const pomXml = pomResponse.data;

        // POM에서 <packaging> 태그 파싱
        const packagingMatch = pomXml.match(/<packaging>([^<]+)<\/packaging>/);
        packaging = packagingMatch ? packagingMatch[1].trim() : 'jar';
        logger.debug('POM 파일에서 packaging 타입 조회', { groupId, artifactId, version: info.version, packaging });
      } catch (error) {
        if (options?.signal?.aborted) throw error;
        packaging = 'jar'; // 조회 실패 시 기본값
      }
    }

    // ArtifactType으로 변환 및 검증
    const artifactType = this.validateArtifactType(packaging);
    const isPomOnly = artifactType === 'pom';

    if (isPomOnly) {
      logger.info('POM-only 패키지 다운로드 (BOM/parent POM)', {
        groupId,
        artifactId,
        version: info.version,
        packaging: artifactType,
      });
    }

    const files: string[] = [];

    // 1. 메인 아티팩트 다운로드 (POM-only가 아닌 경우)
    if (!isPomOnly) {
      const mainArtifactPath = await this.downloadArtifact(
        groupId,
        artifactId,
        info.version,
        destPath,
        artifactType,
        onProgress,
        classifier,
        options
      );
      files.push(mainArtifactPath);

      // 메인 아티팩트 체크섬 파일 다운로드 (.sha1)
      const checksumPath = await this.downloadChecksumFile(
        groupId, artifactId, info.version, destPath, artifactType, classifier, options
      );
      if (checksumPath) files.push(checksumPath);
    }

    // 2. pom 파일 다운로드 (모든 타입에 필요)
    try {
      const pomPath = await this.downloadArtifact(
        groupId,
        artifactId,
        info.version,
        destPath,
        'pom',
        isPomOnly ? onProgress : undefined, // POM-only인 경우에만 진행률 표시
        undefined,
        options
      );
      files.push(pomPath);
      // pom 체크섬 파일 다운로드 (.sha1)
      const checksumPath = await this.downloadChecksumFile(
        groupId, artifactId, info.version, destPath, 'pom', undefined, options
      );
      if (checksumPath) files.push(checksumPath);
    } catch (error) {
      // JAR가 있어도 POM이 없으면 오프라인 Maven 저장소가 불완전하다.
      throw new Error(
        `필수 POM 다운로드 실패 (${groupId}:${artifactId}:${info.version}): ${error instanceof Error ? error.message : String(error)}`
      );
    }

    await waitForDownloadResume(options);
    logger.info('Maven 패키지 다운로드 완료', {
      groupId,
      artifactId,
      version: info.version,
      type: artifactType,
      classifier,
      isPomOnly,
    });

    return files;
  }

  /**
   * 특정 타입의 아티팩트 다운로드
   */
  async downloadArtifact(
    groupId: string,
    artifactId: string,
    version: string,
    destPath: string,
    artifactType: ArtifactType = 'jar',
    onProgress?: (progress: DownloadProgressEvent) => void,
    classifier?: string,
    options?: MavenDownloadOptions
  ): Promise<string> {
    try {
      await waitForDownloadResume(options);
      return await tryMavenRepositories(await this.getRepositories(options?.repositoryUrl), async repoUrl => {
        await waitForDownloadResume(options);
        const downloadUrl = this.buildDownloadUrl(groupId, artifactId, version, artifactType, classifier, repoUrl);
        const fileName = this.buildFileName(artifactId, version, artifactType, classifier);

        // .m2 형식의 디렉토리 구조 생성
        const m2SubPath = this.buildM2Path(groupId, artifactId, version);

        const artifactIdForProgress = `${groupId}:${artifactId}@${version}`;

        // SHA-1 체크섬 조회
        let expectedSha1: string | undefined;
        try {
          const sha1Response = await this.client.get<string>(downloadUrl + '.sha1', { signal: options?.signal });
          await waitForDownloadResume(options);
          expectedSha1 = sha1Response.data.trim().split(' ')[0];
        } catch (error) {
          if (options?.signal?.aborted) throw error;
          // 체크섬 없을 수 있음
        }

        const verifyFile = expectedSha1 === undefined
          ? undefined
          : async (artifactPath: string) => this.verifyChecksum(artifactPath, expectedSha1);

        const filePath = await this.downloadArtifactFile(
          destPath,
          {
            downloadUrl,
            itemId: artifactIdForProgress,
            timeoutMs: 300000,
            relativeFilePath: path.posix.join(m2SubPath, fileName),
            verifyFile,
            verificationFailureMessage: '체크섬 검증 실패',
            signal: options?.signal,
            shouldPause: options?.shouldPause,
          },
          onProgress
        );
        await waitForDownloadResume(options);

        logger.info('Maven 아티팩트 다운로드 완료', {
          groupId,
          artifactId,
          version,
          artifactType,
          classifier,
          filePath,
        });

        return filePath;
      }, error => !options?.signal?.aborted && axios.isAxiosError(error) &&
        (!error.response || [404, 410].includes(error.response.status) || error.response.status >= 500)
      );
    } catch (error) {
      logger.error('Maven 아티팩트 다운로드 실패', {
        groupId,
        artifactId,
        version,
        artifactType,
        classifier,
        error,
      });
      throw error;
    }
  }

  /**
   * POM 파일 다운로드
   */
  async downloadPom(
    groupId: string,
    artifactId: string,
    version: string,
    destPath: string
  ): Promise<string> {
    return this.downloadArtifact(groupId, artifactId, version, destPath, 'pom');
  }

  /**
   * Sources JAR 다운로드
   */
  async downloadSources(
    groupId: string,
    artifactId: string,
    version: string,
    destPath: string
  ): Promise<string> {
    return this.downloadArtifact(groupId, artifactId, version, destPath, 'sources');
  }

  /**
   * Javadoc JAR 다운로드
   */
  async downloadJavadoc(
    groupId: string,
    artifactId: string,
    version: string,
    destPath: string
  ): Promise<string> {
    return this.downloadArtifact(groupId, artifactId, version, destPath, 'javadoc');
  }

  /**
   * 체크섬 검증 (SHA-1)
   */
  async verifyChecksum(filePath: string, expected: string): Promise<boolean> {
    return verifyFileChecksum(filePath, expected, 'sha1');
  }

  /**
   * 다운로드 URL 생성
   */
  private async getRepositories(repositoryUrl?: string): Promise<string[]> {
    return repositoryUrl === undefined ? [this.repoUrl] : getMavenRepositories(repositoryUrl);
  }

  private buildDownloadUrl(
    groupId: string,
    artifactId: string,
    version: string,
    artifactType: ArtifactType,
    classifier?: string,
    repoUrl = this.repoUrl
  ): string {
    const groupPath = groupId.replace(/\./g, '/');
    const fileName = this.buildFileName(artifactId, version, artifactType, classifier);
    return `${repoUrl}/${groupPath}/${artifactId}/${version}/${fileName}`;
  }


  /**
   * .m2 저장소 형식의 경로 생성
   * 예: com/crealytics/spark-excel_2.12/3.5.1_0.20.4/
   */
  private buildM2Path(groupId: string, artifactId: string, version: string): string {
    // groupId의 각 세그먼트를 정규화 (com.example -> com/example)
    const groupPath = groupId
      .split('.')
      .map((segment) => sanitizePath(segment))
      .join('/');
    const safeArtifactId = sanitizePath(artifactId);
    const safeVersion = sanitizePath(version);
    // .m2 저장소 구조는 항상 forward slash 사용 (플랫폼 무관)
    return [groupPath, safeArtifactId, safeVersion].join('/');
  }

  /**
   * 파일명 생성
   * @param artifactId 아티팩트 ID
   * @param version 버전
   * @param artifactType 아티팩트 타입
   * @param classifier 선택적 classifier (네이티브 라이브러리 등)
   */
  private buildFileName(
    artifactId: string,
    version: string,
    artifactType: ArtifactType,
    classifier?: string
  ): string {
    const ext = TYPE_EXTENSION_MAP[artifactType] || '.jar';
    const safeArtifactId = sanitizePath(artifactId);
    const safeVersion = sanitizePath(version);

    // 타입에서 기본 classifier 가져오기
    const typeClassifier = TYPE_CLASSIFIER_MAP[artifactType];

    // 명시적 classifier가 우선, 없으면 타입의 기본 classifier 사용
    const finalClassifier = classifier || typeClassifier;

    if (finalClassifier) {
      const safeClassifier = sanitizePath(finalClassifier);
      return `${safeArtifactId}-${safeVersion}-${safeClassifier}${ext}`;
    }
    return `${safeArtifactId}-${safeVersion}${ext}`;
  }

  /**
   * packaging 문자열을 ArtifactType으로 변환 및 검증
   */
  private validateArtifactType(packaging: string): ArtifactType {
    if (VALID_ARTIFACT_TYPES.includes(packaging as ArtifactType)) {
      return packaging as ArtifactType;
    }

    // 알려지지 않은 타입은 jar로 폴백
    logger.warn('알려지지 않은 packaging 타입, jar로 폴백', { packaging });
    return 'jar';
  }


  /**
   * 체크섬 파일 다운로드 (.sha1)
   */
  private async downloadChecksumFile(
    groupId: string,
    artifactId: string,
    version: string,
    destPath: string,
    artifactType: ArtifactType,
    classifier?: string,
    options?: MavenDownloadOptions
  ): Promise<string | undefined> {
    const baseFileName = this.buildFileName(artifactId, version, artifactType, classifier);

    // .m2 형식의 디렉토리 구조
    const m2SubPath = this.buildM2Path(groupId, artifactId, version);
    const artifactDir = path.join(destPath, m2SubPath);

    try {
      await waitForDownloadResume(options);
      const repositories = await this.getRepositories(options?.repositoryUrl);
      const checksumFileName = `${baseFileName}.sha1`;
      const checksumFilePath = path.join(artifactDir, checksumFileName);

      // 디렉토리 확인 (이미 downloadArtifact에서 생성되었을 것이지만 안전을 위해)
      await fs.ensureDir(artifactDir);
      await waitForDownloadResume(options);

      const sha1Content = await tryMavenRepositories(repositories, async repoUrl => {
        await waitForDownloadResume(options);
        const checksumUrl = this.buildDownloadUrl(groupId, artifactId, version, artifactType, classifier, repoUrl) + '.sha1';
        const response = await this.client.get<string>(checksumUrl, {
          responseType: 'text', timeout: 10000, signal: options?.signal,
        });
        await waitForDownloadResume(options);
        const checksum = response.data.trim().split(/\s+/)[0];
        if (repositories.length > 1 && !(await this.verifyChecksum(path.join(artifactDir, baseFileName), checksum))) {
          throw new Error('다운로드한 파일과 체크섬이 일치하지 않습니다.');
        }
        return checksum;
      });
      await fs.writeFile(checksumFilePath, sha1Content);
      await waitForDownloadResume(options);

      logger.debug('체크섬 파일 다운로드 완료', {
        file: checksumFileName,
      });
      return checksumFilePath;
    } catch (error) {
      if (options?.signal?.aborted) throw error;
      // 체크섬 파일이 없을 수 있으므로 경고만 로깅
      logger.debug('sha1 파일 다운로드 실패 (선택적)', {
        artifactType,
        classifier,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /** 검색 결과의 숫자 버전과 Maven의 공통 한정자를 비교한다. */
  private compareVersions(a: string, b: string): number {
    const left = splitMavenVersion(a);
    const right = splitMavenVersion(b);

    // 1.0과 1.0.0의 숫자 부분을 같게 맞춘 뒤 RC 등의 한정자를 비교한다.
    for (let i = 0; i < Math.max(left.numbers.length, right.numbers.length); i++) {
      const x = left.numbers[i] ?? '0';
      const y = right.numbers[i] ?? '0';
      const compared = mavenVersionCollator.compare(x, y);
      if (compared) return compared;
    }
    for (let i = 0; i < Math.max(left.qualifiers.length, right.qualifiers.length); i++) {
      const x = left.qualifiers[i] ?? '0';
      const y = right.qualifiers[i] ?? '0';
      if (x === y) continue;
      const rankX = mavenPartOrder(x);
      const rankY = mavenPartOrder(y);
      if (rankX !== rankY) return rankX - rankY;
      // 같은 순위의 별칭은 동등하게 처리하고 숫자와 사용자 한정자는 값으로 비교한다.
      if (rankX > 1) {
        const compared = mavenVersionCollator.compare(x, y);
        if (compared) return compared;
      }
    }
    return 0;
  }

  /**
   * groupId:artifactId:version 형식 파싱
   */
  parseCoordinates(coordinates: string): {
    groupId: string;
    artifactId: string;
    version?: string;
  } | null {
    const parts = coordinates.split(':');
    if (parts.length < 2) return null;

    return {
      groupId: parts[0],
      artifactId: parts[1],
      version: parts[2],
    };
  }
}

// 싱글톤 인스턴스
let mavenDownloaderInstance: MavenDownloader | null = null;

export function getMavenDownloader(): MavenDownloader {
  if (!mavenDownloaderInstance) {
    mavenDownloaderInstance = new MavenDownloader();
  }
  return mavenDownloaderInstance;
}
