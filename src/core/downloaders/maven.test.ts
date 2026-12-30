import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { toQueryFailure } from '../../utils/query-error';
import { getMavenDownloader, MavenDownloader } from './maven';

describe('maven downloader', () => {
  let downloader: ReturnType<typeof getMavenDownloader>;

  beforeEach(() => {
    downloader = getMavenDownloader();
  });

  describe('getMavenDownloader', () => {
    it('싱글톤 인스턴스 반환', () => {
      const instance1 = getMavenDownloader();
      const instance2 = getMavenDownloader();
      expect(instance1).toBe(instance2);
    });

    it('type이 maven', () => {
      expect(downloader.type).toBe('maven');
    });
  });

  describe('parseCoordinates', () => {
    it('groupId:artifactId 파싱', () => {
      const result = downloader.parseCoordinates('com.google.code.gson:gson');
      expect(result).toEqual({
        groupId: 'com.google.code.gson',
        artifactId: 'gson',
        version: undefined,
      });
    });

    it('groupId:artifactId:version 파싱', () => {
      const result = downloader.parseCoordinates('com.google.code.gson:gson:2.10.1');
      expect(result).toEqual({
        groupId: 'com.google.code.gson',
        artifactId: 'gson',
        version: '2.10.1',
      });
    });

    it('잘못된 형식은 null 반환', () => {
      expect(downloader.parseCoordinates('invalid')).toBeNull();
      expect(downloader.parseCoordinates('')).toBeNull();
    });

    it('복잡한 groupId 처리', () => {
      const result = downloader.parseCoordinates('org.springframework.boot:spring-boot-starter:3.2.0');
      expect(result).toEqual({
        groupId: 'org.springframework.boot',
        artifactId: 'spring-boot-starter',
        version: '3.2.0',
      });
    });
  });
});

// MavenDownloader 클래스 메서드 테스트 (모킹)

describe('MavenDownloader 클래스 메서드 테스트', () => {
  let downloader: MavenDownloader;

  beforeEach(() => {
    vi.clearAllMocks();
    downloader = new MavenDownloader();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('getVersions', () => {
    it('metadata.xml에서 버전 목록 조회', async () => {
      const mockClient = {
        get: vi.fn().mockResolvedValue({
          data: `<?xml version="1.0" encoding="UTF-8"?>
            <metadata>
              <groupId>com.google.code.gson</groupId>
              <artifactId>gson</artifactId>
              <versioning>
                <versions>
                  <version>2.10.0</version>
                  <version>2.10.1</version>
                </versions>
                <lastUpdated>20231213</lastUpdated>
              </versioning>
            </metadata>`,
        }),
      };
      (downloader as any).client = mockClient;

      const versions = await downloader.getVersions('com.google.code.gson:gson');

      expect(versions).toContain('2.10.1');
      expect(versions).toContain('2.10.0');
    });
  });

  describe('getPackageMetadata', () => {
    it('메타데이터 조회 성공', async () => {
      const mockClient = {
        get: vi.fn().mockImplementation((url: string) => {
          if (url.includes('.sha1')) {
            return Promise.resolve({
              data: 'a1b2c3d4e5f6',
            });
          }
          // Search API 응답
          return Promise.resolve({
            data: {
              response: {
                docs: [
                  {
                    id: 'com.google.code.gson:gson',
                    g: 'com.google.code.gson',
                    a: 'gson',
                    v: '2.10.1',
                    p: 'jar',
                    latestVersion: '2.10.1',
                  },
                ],
              },
            },
          });
        }),
      };
      (downloader as any).client = mockClient;

      const metadata = await downloader.getPackageMetadata('com.google.code.gson:gson', '2.10.1');

      expect(metadata.name).toBe('com.google.code.gson:gson');
      expect(metadata.version).toBe('2.10.1');
      expect(metadata.type).toBe('maven');
    });
  });

  describe('buildDownloadUrl', () => {
    it('POM URL 생성', () => {
      const url = (downloader as any).buildDownloadUrl(
        'com.google.code.gson',
        'gson',
        '2.10.1',
        'pom'
      );
      expect(url).toBe(
        'https://repo1.maven.org/maven2/com/google/code/gson/gson/2.10.1/gson-2.10.1.pom'
      );
    });
  });

  describe('buildFileName', () => {
    it('sources artifact type 파일명', () => {
      const fileName = (downloader as any).buildFileName('gson', '2.10.1', 'sources');
      expect(fileName).toBe('gson-2.10.1-sources.jar');
    });

    it('javadoc artifact type 파일명', () => {
      const fileName = (downloader as any).buildFileName('gson', '2.10.1', 'javadoc');
      expect(fileName).toBe('gson-2.10.1-javadoc.jar');
    });
  });

  describe('validateArtifactType', () => {
    it('sources 타입을 유지', () => {
      expect((downloader as any).validateArtifactType('sources')).toBe('sources');
    });

    it('javadoc 타입을 유지', () => {
      expect((downloader as any).validateArtifactType('javadoc')).toBe('javadoc');
    });
  });

  describe('parseMetadataXml', () => {
    it('버전 목록 추출', () => {
      const xml = `<?xml version="1.0" encoding="UTF-8"?>
        <metadata>
          <groupId>com.google.code.gson</groupId>
          <artifactId>gson</artifactId>
          <versioning>
            <versions>
              <version>2.9.0</version>
              <version>2.10.0</version>
              <version>2.10.1</version>
            </versions>
            <lastUpdated>20231213</lastUpdated>
          </versioning>
        </metadata>`;

      const versions = downloader['parseMetadataXml'](xml, 'com.google.code.gson', 'gson');

      expect(versions).toContain('2.9.0');
      expect(versions).toContain('2.10.0');
      expect(versions).toContain('2.10.1');
      expect(versions.length).toBe(3);
    });

    it('빈 XML에서 빈 배열 반환', () => {
      const xml = '<metadata></metadata>';
      const versions = downloader['parseMetadataXml'](xml, 'com.google.code.gson', 'gson');
      expect(versions).toHaveLength(0);
    });
  });

  describe('getVersionsFromMetadata', () => {
    it('metadata.xml에서 버전 목록 조회 성공', async () => {
      const mockClient = {
        get: vi.fn().mockResolvedValue({
          data: `<?xml version="1.0" encoding="UTF-8"?>
            <metadata>
              <versioning>
                <versions>
                  <version>2.10.0</version>
                  <version>2.10.1</version>
                </versions>
              </versioning>
            </metadata>`,
        }),
      };
      (downloader as any).client = mockClient;

      const versions = await (downloader as any).getVersionsFromMetadata('com.google.code.gson', 'gson');

      expect(versions).toContain('2.10.0');
      expect(versions).toContain('2.10.1');
    });

    it('조회 실패 시 예외 발생', async () => {
      const mockClient = {
        get: vi.fn().mockRejectedValue(new Error('Network Error')),
      };
      (downloader as any).client = mockClient;

      await expect((downloader as any).getVersionsFromMetadata('invalid', 'package'))
        .rejects.toThrow('Network Error');
    });
  });

  describe('getVersionsFromSearchApi', () => {
    it('Search API에서 버전 목록 조회', async () => {
      const mockClient = {
        get: vi.fn().mockResolvedValue({
          data: {
            response: {
              numFound: 3,
              docs: [
                { g: 'com.google.code.gson', a: 'gson', v: '2.10.1' },
                { g: 'com.google.code.gson', a: 'gson', v: '2.10.0' },
                { g: 'com.google.code.gson', a: 'gson', v: '2.9.1' },
              ],
            },
          },
        }),
      };
      (downloader as any).client = mockClient;

      const versions = await (downloader as any).getVersionsFromSearchApi('com.google.code.gson', 'gson');

      expect(versions).toContain('2.10.1');
      expect(versions).toContain('2.10.0');
      expect(versions).toContain('2.9.1');
    });

    it('조회 실패 시 예외 발생', async () => {
      const mockClient = {
        get: vi.fn().mockRejectedValue(new Error('Network Error')),
      };
      (downloader as any).client = mockClient;

      await expect((downloader as any).getVersionsFromSearchApi('invalid', 'package'))
        .rejects.toThrow('Network Error');
    });
  });

  describe('downloadPom', () => {
    it('downloadArtifact를 pom 타입으로 호출', async () => {
      const mockDownloadArtifact = vi.fn().mockResolvedValue('/path/to/file.pom');
      (downloader as any).downloadArtifact = mockDownloadArtifact;

      await downloader.downloadPom('com.google.code.gson', 'gson', '2.10.1', '/dest');

      expect(mockDownloadArtifact).toHaveBeenCalledWith(
        'com.google.code.gson', 'gson', '2.10.1', '/dest', 'pom'
      );
    });
  });

  describe('downloadSources', () => {
    it('downloadArtifact를 sources 타입으로 호출', async () => {
      const mockDownloadArtifact = vi.fn().mockResolvedValue('/path/to/file-sources.jar');
      (downloader as any).downloadArtifact = mockDownloadArtifact;

      await downloader.downloadSources('com.google.code.gson', 'gson', '2.10.1', '/dest');

      expect(mockDownloadArtifact).toHaveBeenCalledWith(
        'com.google.code.gson', 'gson', '2.10.1', '/dest', 'sources'
      );
    });
  });

  describe('downloadJavadoc', () => {
    it('downloadArtifact를 javadoc 타입으로 호출', async () => {
      const mockDownloadArtifact = vi.fn().mockResolvedValue('/path/to/file-javadoc.jar');
      (downloader as any).downloadArtifact = mockDownloadArtifact;

      await downloader.downloadJavadoc('com.google.code.gson', 'gson', '2.10.1', '/dest');

      expect(mockDownloadArtifact).toHaveBeenCalledWith(
        'com.google.code.gson', 'gson', '2.10.1', '/dest', 'javadoc'
      );
    });
  });
});

// Maven 검색 안정성 개선 테스트
describe('Maven 검색 경로와 오류 처리', () => {
  let downloader: MavenDownloader;

  beforeEach(() => {
    vi.clearAllMocks();
    downloader = new MavenDownloader();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('parseMavenQuery', () => {
    it('keyword 형식 파싱', () => {
      const result = (downloader as any).parseMavenQuery('spring-boot');
      expect(result).toEqual({
        type: 'keyword',
        keyword: 'spring-boot',
      });
    });

    it('coordinates 형식 파싱 (colon 포함)', () => {
      const result = (downloader as any).parseMavenQuery('org.springframework.boot:spring-boot');
      expect(result).toEqual({
        type: 'coordinates',
        groupId: 'org.springframework.boot',
        artifactId: 'spring-boot',
      });
    });

    it('coordinates 형식 공백 제거', () => {
      const result = (downloader as any).parseMavenQuery(
        '  org.springframework.boot : spring-boot  '
      );
      expect(result).toEqual({
        type: 'coordinates',
        groupId: 'org.springframework.boot',
        artifactId: 'spring-boot',
      });
    });

    it('colon이 하나만 있는 경우도 coordinates로 처리', () => {
      const result = (downloader as any).parseMavenQuery('group:artifact');
      expect(result).toEqual({
        type: 'coordinates',
        groupId: 'group',
        artifactId: 'artifact',
      });
    });
  });

  describe('searchPackages', () => {
    const primary = 'https://search.maven.org/solrsearch/select';
    const secondary = 'https://central.sonatype.com/solrsearch/select';
    const get = vi.fn();
    const result = { g: 'com.example', a: 'open', latestVersion: '2.1' };
    const response = (...docs: unknown[]) => ({
      data: { response: { numFound: docs.length, docs } },
    });

    beforeEach(() => {
      get.mockReset();
      Object.assign(downloader, { client: { get } });
    });

    it('키워드를 공개 검색 API에 GET으로 전달하고 좌표와 버전을 반환한다', async () => {
      get
        .mockResolvedValueOnce(response(result, { g: 'org.example', a: 'open-api', v: '1.0' }))
        .mockResolvedValueOnce(response());

      expect(await downloader.searchPackages(' open ')).toEqual([
        {
          name: 'com.example:open',
          version: '2.1',
          type: 'maven',
          metadata: { groupId: 'com.example', artifactId: 'open' },
        },
        {
          name: 'org.example:open-api',
          version: '1.0',
          type: 'maven',
          metadata: { groupId: 'org.example', artifactId: 'open-api' },
        },
      ]);
      expect(get).toHaveBeenCalledTimes(2);
      expect(get).toHaveBeenCalledWith(primary, {
        params: { q: 'open', rows: 20, wt: 'json' },
        timeout: 3000,
      });
    });

    it.each([
      { response: { status: 403 } },
      { response: { status: 504 } },
      { code: 'ECONNABORTED' },
      { code: 'ENOTFOUND' },
    ])('첫 요청 실패 시 다른 공개 검색 API로 전환한다 (%j)', async (error) => {
      get.mockRejectedValueOnce(error).mockResolvedValueOnce(response(result));
      expect(await downloader.searchPackages('open')).toMatchObject([{ name: 'com.example:open' }]);
      expect(get.mock.calls.map(([url]) => url)).toEqual([primary, secondary]);
      expect(get.mock.calls[1][1].params).toEqual(get.mock.calls[0][1].params);
    });

    it('첫 검색이 성공해도 누락된 Spark 3.5 후보를 보충하고 20건 제한 전에 정렬한다', async () => {
      const g = 'org.opensearch.client';
      const older = Array.from({ length: 20 }, (_, i) => ({
        g,
        a: `opensearch-spark-30_2.${i}`,
        latestVersion: '1.3.0',
      }));
      get
        .mockResolvedValueOnce(response(...older))
        .mockResolvedValueOnce(
          response(
            { g, a: 'opensearch-spark-35_2.12', latestVersion: '2.0.0' },
            { g, a: 'opensearch-spark-35_2.13', latestVersion: '2.0.0' }
          )
        );

      const results = await downloader.searchPackages('opensearch-spark-35');
      expect(get.mock.calls.map(([url]) => url)).toEqual([primary, secondary]);
      expect(get.mock.calls[1][1].timeout).toBe(3000);
      expect(get.mock.calls[1][1].params).toEqual({
        q: 'a:opensearch-spark-35*',
        rows: 20,
        wt: 'json',
      });
      expect(results).toHaveLength(20);
      expect(results.slice(0, 2).map((pkg) => pkg.name)).toEqual([
        `${g}:opensearch-spark-35_2.12`,
        `${g}:opensearch-spark-35_2.13`,
      ]);
      expect(results.some((pkg) => pkg.name === `${g}:opensearch-spark-30_2.12`)).toBe(true);
    });

    it('두 목록에서 같은 좌표는 높은 버전만 남기고 다른 그룹과 Scala 버전은 보존한다', async () => {
      const pkg = { g: 'example', a: 'spark-35_2.12', latestVersion: '1.9' };
      get
        .mockResolvedValueOnce(response(pkg, { ...pkg, g: 'other', latestVersion: '3.0' }))
        .mockResolvedValueOnce(
          response(
            { ...pkg, latestVersion: '1.10' },
            { ...pkg, latestVersion: '1.2' },
            { ...pkg, g: 'other', latestVersion: '2.0' },
            { ...pkg, a: 'spark-35_2.13' }
          )
        );
      const results = await downloader.searchPackages('spark-35');
      expect(results).toHaveLength(3);
      expect(Object.fromEntries(results.map((pkg) => [pkg.name, pkg.version]))).toEqual({
        'example:spark-35_2.12': '1.10',
        'other:spark-35_2.12': '3.0',
        'example:spark-35_2.13': '1.9',
      });
    });

    it('첫 API가 정상 0건이어도 다른 색인의 후보를 반환한다', async () => {
      get.mockResolvedValueOnce(response()).mockResolvedValueOnce(response(result));
      expect(await downloader.searchPackages('open')).toMatchObject([{ name: 'com.example:open' }]);
      expect(get).toHaveBeenCalledTimes(2);
    });

    it('첫 목록이 비어 있으면 보충 검색 실패를 결과 없음으로 숨기지 않는다', async () => {
      get.mockResolvedValueOnce(response()).mockRejectedValueOnce({ response: { status: 403 } });
      await expect(downloader.searchPackages('open')).rejects.toMatchObject({
        failure: { code: 'HTTP', status: 403 },
      });
      expect(get.mock.calls[1][1].timeout).toBe(10000);
    });

    it('첫 요청이 시간 초과돼도 접두어 검색으로 Scala 버전을 찾는다', async () => {
      get
        .mockRejectedValueOnce({ code: 'ECONNABORTED' })
        .mockResolvedValueOnce(response({ g: 'example', a: 'spark-35_2.13', v: '2.0' }));
      expect(await downloader.searchPackages('spark-35_2.13')).toMatchObject([
        { name: 'example:spark-35_2.13', version: '2.0' },
      ]);
      expect(get.mock.calls[1][1].params.q).toBe('a:spark-35_2.13*');
    });

    it('요청이 취소되면 부분 결과로 바꾸지 않는다', async () => {
      const cancellation = { __CANCEL__: true };
      get.mockResolvedValueOnce(response(result)).mockRejectedValueOnce(cancellation);
      await expect(downloader.searchPackages('open')).rejects.toMatchObject({
        cause: cancellation,
      });
    });

    it('두 색인에 모두 후보가 없으면 빈 결과를 반환한다', async () => {
      get.mockResolvedValue(response());
      expect(await downloader.searchPackages('nonexistent')).toEqual([]);
      expect(get).toHaveBeenCalledTimes(2);
    });

    it.each([{ response: { status: 403 } }, { code: 'ETIMEDOUT' }, { response: { status: 429 } }])(
      '보충 검색 실패 시 첫 번째 검색 결과를 유지한다 (%j)',
      async (error) => {
        get.mockResolvedValueOnce(response(result)).mockRejectedValueOnce(error);
        expect(await downloader.searchPackages('open')).toMatchObject([
          { name: 'com.example:open' },
        ]);
        expect(get).toHaveBeenCalledTimes(2);
      }
    );

    it('보충 검색의 잘못된 응답은 유효한 첫 목록을 덮어쓰지 않는다', async () => {
      get
        .mockResolvedValueOnce(response(result))
        .mockResolvedValueOnce({ data: '<html>error</html>' });
      expect(await downloader.searchPackages('open')).toMatchObject([{ name: 'com.example:open' }]);
      expect(get).toHaveBeenCalledTimes(2);
    });

    it('복합 검색식은 아티팩트 접두어로 변환하지 않는다', async () => {
      get.mockResolvedValue(response());
      const query = 'spring-boot OR starter';
      await downloader.searchPackages(query);
      expect(get.mock.calls.map(([, config]) => config.params.q)).toEqual([query, query]);
    });

    it.each([
      { numFound: 1, docs: [] },
      { numFound: 0, docs: [result] },
      { numFound: -1, docs: [] },
      { numFound: '0', docs: [] },
    ])('결과 수와 첫 페이지가 모순되면 대체 API를 조회한다 (%j)', async (invalid) => {
      get
        .mockResolvedValueOnce({ data: { response: invalid } })
        .mockResolvedValueOnce(response(result));
      expect(await downloader.searchPackages('open')).toMatchObject([{ name: 'com.example:open' }]);
      expect(get.mock.calls.map(([url]) => url)).toEqual([primary, secondary]);
    });

    it('오류 상태의 검색 응답은 정상 0건으로 표시하지 않는다', async () => {
      get.mockResolvedValue({
        data: { responseHeader: { status: 500 }, response: { numFound: 0, docs: [] } },
      });
      await expect(downloader.searchPackages('open')).rejects.toMatchObject({
        failure: { code: 'INVALID_RESPONSE' },
      });
      expect(get).toHaveBeenCalledTimes(2);
    });

    it('HTML 차단 페이지가 200으로 와도 다른 API를 사용한다', async () => {
      get
        .mockResolvedValueOnce({ data: '<html>blocked</html>' })
        .mockResolvedValueOnce(response(result));
      expect(await downloader.searchPackages('open')).toMatchObject([{ version: '2.1' }]);
      expect(get).toHaveBeenCalledTimes(2);
    });

    it.each([null, { g: 'test', a: 'open' }, { a: 'open', latestVersion: '1' }])(
      '잘못된 검색 응답을 정상 0건으로 처리하지 않는다 (%j)',
      async (doc) => {
        get.mockResolvedValue(response(doc));
        await expect(
          downloader.searchPackages('open').catch(toQueryFailure)
        ).resolves.toMatchObject({
          code: 'INVALID_RESPONSE',
        });
        expect(get).toHaveBeenCalledTimes(2);
      }
    );

    it('양쪽에서 403이면 실제 HTTP 상태와 원인을 보존한다', async () => {
      const forbidden = { response: { status: 403 } };
      get.mockRejectedValue(forbidden);
      const search = downloader.searchPackages('open');
      await expect(search).rejects.toMatchObject({
        cause: forbidden,
        message: expect.stringMatching(/Maven 검색 실패.*HTTP 403/s),
      });
      await expect(search.catch(toQueryFailure)).resolves.toMatchObject({
        code: 'HTTP',
        status: 403,
      });
      expect(get).toHaveBeenCalledTimes(2);
    });

    it.each([
      [{ code: 'SELF_SIGNED_CERT_IN_CHAIN' }, 'TLS_CERTIFICATE'],
      [{ response: { status: 429 } }, 'HTTP'],
      [{ response: { status: 400 } }, 'HTTP'],
    ] as const)(
      '인증서 오류, 요청 제한, 잘못된 쿼리는 재시도하지 않는다 (%j)',
      async (error, code) => {
        get.mockRejectedValue(error);
        const search = downloader.searchPackages('open');
        await expect(search).rejects.toMatchObject({ cause: error });
        await expect(search.catch(toQueryFailure)).resolves.toMatchObject({ code });
        expect(get).toHaveBeenCalledTimes(1);
      }
    );

    it('검색어에 timeout이 포함돼도 429 오류 분류를 유지한다', async () => {
      const error = { response: { status: 429 } };
      get.mockRejectedValue(error);
      const search = downloader.searchPackages('example:timeout');
      await expect(search).rejects.toMatchObject({ cause: error });
      await expect(search.catch(toQueryFailure)).resolves.toMatchObject({
        code: 'HTTP',
        status: 429,
      });
      expect(get).toHaveBeenCalledTimes(1);
    });

    it('Central 좌표는 저장소의 메타데이터에서 버전을 최신순으로 조회한다', async () => {
      get.mockResolvedValueOnce({
        data: '<metadata><versioning><versions><version>1.0</version><version>2.1</version></versions></versioning></metadata>',
      });
      expect(await downloader.searchPackages(' com.example : open ')).toMatchObject([
        { name: 'com.example:open', version: '2.1' },
        { name: 'com.example:open', version: '1.0' },
      ]);
      expect(get).toHaveBeenCalledTimes(1);
      expect(get.mock.calls[0][0]).toBe(
        'https://repo1.maven.org/maven2/com/example/open/maven-metadata.xml'
      );
    });

    it.each([
      '<groupId>other</groupId><artifactId>open</artifactId>',
      '<groupId>example</groupId><artifactId>other</artifactId>',
    ])('XML의 좌표가 다르면 정확한 좌표로 공개 API를 조회한다 (%s)', async (coordinates) => {
      get
        .mockResolvedValueOnce({
          data: `<metadata>${coordinates}<versioning><versions><version>9.9</version></versions></versioning></metadata>`,
        })
        .mockResolvedValueOnce(response({ g: 'example', a: 'open', v: '1.0' }));
      expect(await downloader.searchPackages('example:open')).toMatchObject([
        { name: 'example:open', version: '1.0' },
      ]);
      expect(get.mock.calls[1][0]).toBe(primary);
    });

    it('형식이 잘못된 XML 버전 목록은 공개 API에서 다시 조회한다', async () => {
      get
        .mockResolvedValueOnce({
          data: '<metadata><versioning><versions>invalid</versions></versioning></metadata>',
        })
        .mockResolvedValueOnce(response({ g: 'example', a: 'open', v: '1.0' }));
      expect(await downloader.getVersions('example:open')).toEqual(['1.0']);
      expect(get.mock.calls[1][0]).toBe(primary);
    });

    it('XML의 버전 목록만 읽고 같은 숫자 버전의 정식판을 사전 출시판보다 앞에 둔다', async () => {
      get.mockResolvedValueOnce({
        data: `<metadata>
          <groupId>example</groupId><artifactId>open</artifactId><version>9.9</version>
          <versioning><versions>
            <version>1.0.0-RC1</version><version>1.0.0</version><version>1.0.0-RC2</version>
            <version>1.1.0-beta</version><version>0.9.0</version>
          </versions></versioning>
        </metadata>`,
      });
      const results = await downloader.searchPackages('example:open');
      expect(results.map(({ version }) => version)).toEqual([
        '1.1.0-beta',
        '1.0.0',
        '1.0.0-RC2',
        '1.0.0-RC1',
        '0.9.0',
      ]);
    });

    it.each(['RELEASE', 'Final', 'GA'])(
      '정식판 %s 표기보다 숫자 패치 버전을 먼저 비교한다',
      async (suffix) => {
        const versions = [
          `1.0.${suffix}`,
          `1.0.1.${suffix}`,
          '1.0.1-RC1',
          '1.0.1-M1',
          '1.0.0-beta',
        ];
        get.mockResolvedValueOnce({
          data: `<metadata><versioning><versions>${versions.map((v) => `<version>${v}</version>`).join('')}</versions></versioning></metadata>`,
        });
        expect(await downloader.getVersions('example:open')).toEqual([
          `1.0.1.${suffix}`,
          '1.0.1-RC1',
          '1.0.1-M1',
          `1.0.${suffix}`,
          '1.0.0-beta',
        ]);
      }
    );

    it('숫자 버전의 끝자리 0 개수가 달라도 출시 후보의 순번으로 비교한다', async () => {
      get.mockResolvedValue({
        data: `<metadata><versioning><versions>
          <version>1.0.0-RC1</version><version>1.0-RC2</version>
        </versions></versioning></metadata>`,
      });
      expect(await downloader.getVersions('example:open')).toEqual(['1.0-RC2', '1.0.0-RC1']);
      expect(
        await downloader.searchPackages('example:open', 'https://repo.example.test/releases')
      ).toMatchObject([{ name: 'example:open', version: '1.0-RC2' }]);
    });

    it('숫자 버전을 먼저 비교하고 같은 버전은 한정자와 순번으로 정렬한다', () => {
      const ordered = [
        '1.0.1-beta',
        '1.0-sp1',
        '1.0.0.Final',
        '1-SNAPSHOT',
        '1.0-RC10',
        '1.0.0.CR2',
        '1.0-M1',
        '1.0-beta1',
        '1.0.0-alpha2',
        '0.9.9',
      ];
      for (let i = 0; i < ordered.length; i++) {
        for (let j = i + 1; j < ordered.length; j++) {
          expect(downloader['compareVersions'](ordered[i], ordered[j])).toBeGreaterThan(0);
          expect(downloader['compareVersions'](ordered[j], ordered[i])).toBeLessThan(0);
        }
      }
      expect(downloader['compareVersions']('1.0.0-RC2', '1.0.cr2')).toBe(0);
      expect(downloader['compareVersions']('1.0.GA', '1.0.0')).toBe(0);
    });

    it('단일 버전을 숫자로 변환하지 않고 그대로 유지한다', async () => {
      get.mockResolvedValueOnce({
        data: '<metadata><versioning><versions><version>1.00</version></versions></versioning></metadata>',
      });
      expect(await downloader.getVersions('example:open')).toEqual(['1.00']);
    });

    it('메타데이터가 없으면 정확한 좌표로만 버전을 검색한다', async () => {
      get
        .mockRejectedValueOnce({ response: { status: 404 } })
        .mockResolvedValueOnce(response({ g: 'com.example', a: 'open', v: '2.1' }));
      expect(await downloader.searchPackages('com.example:open')).toMatchObject([
        { name: 'com.example:open', version: '2.1' },
      ]);
      expect(get.mock.calls[1][1].params).toMatchObject({
        q: 'g:"com.example" AND a:"open"',
        core: 'gav',
      });
    });

    it.each([
      { g: 'other', a: 'open', v: '9.9' },
      { g: 'com.example', a: 'other', v: '9.9' },
      { v: '9.9' },
    ])('대체 버전 응답의 좌표가 다르거나 누락되면 다른 검색 API를 조회한다 (%j)', async (doc) => {
      get
        .mockRejectedValueOnce({ response: { status: 403 } })
        .mockResolvedValueOnce(response(doc))
        .mockResolvedValueOnce(response({ g: 'com.example', a: 'open', v: '2.1' }));
      expect(await downloader.searchPackages('com.example:open')).toMatchObject([
        { name: 'com.example:open', version: '2.1' },
      ]);
      expect(get.mock.calls.slice(1).map(([url]) => url)).toEqual([primary, secondary]);
    });

    it('마지막 대체 응답에도 다른 좌표가 섞이면 버전 목록을 거부한다', async () => {
      get
        .mockRejectedValueOnce({ response: { status: 404 } })
        .mockResolvedValue(
          response({ g: 'example', a: 'open', v: '1.0' }, { g: 'other', a: 'open', v: '9.9' })
        );
      await expect(downloader.getVersions('example:open')).rejects.toMatchObject({
        failure: { code: 'INVALID_RESPONSE' },
      });
    });

    it.each(['', 'example:', 'example:..', 'example:../other', ':artifact'])(
      '비어 있거나 잘못된 좌표는 저장소에 요청하지 않는다 (%s)',
      async (query) => {
        expect(await downloader.searchPackages(query)).toEqual([]);
        expect(get).not.toHaveBeenCalled();
      }
    );

    it('좌표 조회의 인증서 오류를 검색 API 성공으로 숨기지 않는다', async () => {
      const error = { code: 'SELF_SIGNED_CERT_IN_CHAIN' };
      get.mockRejectedValue(error);
      await expect(downloader.searchPackages('example:open')).rejects.toMatchObject({
        cause: error,
      });
      expect(get).toHaveBeenCalledTimes(1);
    });

    it('외부 저장소의 키워드나 실패한 좌표를 Central로 보내지 않는다', async () => {
      const repository = 'https://repo.example.test/releases';
      await expect(downloader.searchPackages('open', repository)).rejects.toThrow(
        'groupId:artifactId'
      );
      await expect(downloader.searchPackages('example:', repository)).rejects.toThrow(
        'groupId:artifactId'
      );
      get.mockRejectedValueOnce({ response: { status: 403 } });
      await expect(downloader.searchPackages('example:open', repository)).rejects.toThrow();
      expect(get).toHaveBeenCalledTimes(1);
      expect(get.mock.calls[0][0]).toBe(repository + '/example/open/maven-metadata.xml');
    });
  });
});
