# Downloaders

## 개요
- 목적: 각 패키지 관리자별 패키지 검색 및 다운로드 구현
- 위치: `src/core/downloaders/`
- 공통 체크섬 검증은 `src/core/shared/integrity/checksum.ts`를 통해 공유한다. `pip`, `conda`, `maven`, Docker blob 다운로드, 캐시 검증, OS GPG verifier가 이 유틸리티를 재사용한다.
- `src/core/downloaders/lang-shared/base-language-downloader.ts`가 언어 패키지 공통 다운로드 레이어를 제공한다. 현재 `pip`, `conda`, `npm`, `maven`이 스트림 저장, 진행률 계산, 파일명 정규화, 검증 실패 시 정리 로직을 공유한다.
- downloader와 resolver의 조회 경계는 `src/core/ports/package-metadata-port.ts`, `src/core/ports/package-fetch-port.ts`에 정의한다.

---

## PipDownloader

### 개요
- 목적: PyPI 패키지 검색 및 다운로드
- 위치: `src/core/downloaders/pip.ts`
- 커스텀 인덱스용 Simple API 조회는 `src/core/shared/pip-simple-api-client.ts`를 재사용한다.
- 파일 저장과 진행률 이벤트 생성은 `BaseLanguageDownloader`가 담당하고, `PipDownloader`는 release 선택과 제공된 해시 중 검증할 알고리즘을 제공한다.

### 클래스 구조

| 메서드 | 파라미터 | 반환값 | 설명 |
|--------|----------|--------|------|
| `searchPackages` | query: string, indexUrl?: string | Promise<PackageInfo[]> | PyPI에서 패키지 검색 |
| `getVersions` | packageName: string, indexUrl?: string | Promise<string[]> | 패키지의 사용 가능한 버전 목록 조회 |
| `getPackageMetadata` | name, version, indexUrl? | Promise<PackageInfo> | 메타데이터와 선택된 다운로드 URL 조회 |
| `downloadPackage` | info: PackageInfo, destPath: string, onProgress? | Promise<string> | 패키지 파일 경로 반환 |
| `getReleasesForArch` | name, version, arch?, pythonVersion?, targetOS? | Promise<PyPIRelease[]> | 특정 아키텍처용 릴리즈 필터링 |
| `verifyChecksum` | filePath, expectedHash, algorithm? | Promise<boolean> | 기본 SHA256; 지정한 알고리즘으로 검증 |
| `setPipTargetPlatform` | platform: PipTargetPlatform 또는 null | void | 후속 메타데이터 조회의 대상 환경 설정 |

### 내부 메서드

| 메서드 | 설명 |
|--------|------|
| `selectBestRelease` | Python 버전, OS, 아키텍처에 맞는 최적 릴리즈 선택 |

### 속성

| 속성 | 타입 | 설명 |
|------|------|------|
| `type` | PackageType | 'pip' |
| `baseUrl` | string | PyPI API URL |
| `client` | AxiosInstance | HTTP 클라이언트 |

### 다운로드 옵션

```typescript
// Downloader 메서드의 별도 options 인수가 아니라 인스턴스에 설정한다.
interface PipTargetPlatform {
  os: 'linux' | 'macos' | 'windows';
  arch: 'x86_64' | 'aarch64' | 'arm64' | 'i386' | 'amd64' | 'arm/v7' | '386';
  pythonVersion?: string;
  linuxDistro?: string;
  glibcVersion?: string;
  macosVersion?: string;
}
```

### 사용 예시
```typescript
import { getPipDownloader } from './core/downloaders/pip';

const downloader = getPipDownloader();
const results = await downloader.searchPackages('requests');
const versions = await downloader.getVersions('requests');

// 특정 Python/OS/아키텍처용 파일 선택 후 다운로드
// 설정을 공유하지 않으려면 new PipDownloader()를 사용한다.
downloader.setPipTargetPlatform({ os: 'linux', arch: 'x86_64', pythonVersion: '3.11' });
try {
  const info = await downloader.getPackageMetadata('numpy', '1.26.0');
  const filePath = await downloader.downloadPackage(info, '/tmp/downloads');
  console.log(filePath); // /tmp/downloads/pip/<artifact fingerprint>/<wheel 파일명>
} finally {
  downloader.setPipTargetPlatform(null);
}
```

일반 다운로드 작업의 `PipDownloadOptions`는 `src/types/download/options.ts`의 `DownloadOptions` 확장 타입입니다. `preferWheel` 옵션은 없으며, 다운로더는 자체 호환성 선택 규칙을 사용합니다. resolver가 선택한 `metadata.downloadUrl`이 있으면 이를 재사용하고, pip 파일은 `pip/<artifact fingerprint>/` 아래에 저장하여 같은 이름의 다른 산출물을 구분합니다.

---

## CondaDownloader

### 개요
- 목적: Anaconda/Conda-forge 패키지 검색 및 다운로드
- 위치: `src/core/downloaders/conda.ts`
- 파일 저장과 진행률 이벤트 생성은 `BaseLanguageDownloader`가 담당하고, `CondaDownloader`는 repodata 기반 파일 선택과 MD5/SHA256 검증 기준을 제공한다.

### 클래스 구조

| 메서드 | 파라미터 | 반환값 | 설명 |
|--------|----------|--------|------|
| `searchPackages` | query: string, channel?: string | Promise<PackageInfo[]> | Anaconda에서 패키지 검색 |
| `getVersions` | packageName: string, channel?: string | Promise<string[]> | 패키지 버전 목록 조회 |
| `getPackageMetadata` | name, version, channel?, arch? | Promise<PackageInfo> | 패키지 메타데이터 조회 |
| `downloadPackage` | info: PackageInfo, destPath: string, onProgress? | Promise<string> | 선택된 파일 다운로드 |
| `getPackageFiles` | name: string, channel?: string | Promise<CondaPackageFile[]> | 패키지 파일 목록 조회 |
| `verifyChecksum` | filePath, expectedHash, algorithm?: md5 또는 sha256 | Promise<boolean> | 기본 MD5, 명시적으로 SHA256 선택 가능 |
| `clearCache` | - | void | repodata 캐시 초기화 |

### 내부 메서드

| 메서드 | 설명 |
|--------|------|
| `getRepoData` | Worker의 repodata 재조회용 참조 가져오기 (zstd/디스크 캐싱) |
| `findPackageInRepoData` | repodata에서 패키지 검색 |
| `selectBestFile` | Anaconda API fallback에서 버전/아키텍처에 맞는 파일 선택 |
| `getPackageMetadataFallback` | Anaconda API fallback 조회 |
| `mapArch` | subdir를 공통 Architecture로 변환 (linux-64 → x86_64 등) |

### 속성

| 속성 | 타입 | 설명 |
|------|------|------|
| `type` | PackageType | 'conda' |
| `apiUrl` | string | Anaconda API URL |
| `condaUrl` | string | Conda 패키지 저장소 URL |
| `repodataCache` | Map<string, RepoData | RepodataReference> | 운영 경로는 Worker 재조회용 참조만 보관 |
| `client` | AxiosInstance | HTTP 클라이언트 |

### 다운로드 옵션

```typescript
// CondaDownloader.downloadPackage(info, destPath, onProgress?)
// info.metadata.repository: 'conda-forge/numpy'
// info.metadata.downloadUrl: resolver가 대상 환경에 맞게 선택한 URL
// info.arch: 공통 Architecture 값
```

`CondaDownloadOptions`라는 downloader 전용 타입은 없습니다. Python/OS/CUDA 조건은 `CondaResolver.resolveDependencies()`에서 처리하고, 결과의 `PackageInfo`를 다운로더에 전달합니다. `getPackageMetadata(name, version, channel, arch)`는 Python 버전/OS 인수를 받지 않으므로 대상 환경이 중요하면 resolver를 사용합니다.

### 채널 설정
```typescript
// CondaChannel은 모듈 내부 문자열 타입이며 enum/상수로 export되지 않는다.
type CondaChannel = 'conda-forge' | 'main' | 'anaconda' | 'defaults' | string;
await downloader.searchPackages('numpy', 'conda-forge');
await downloader.searchPackages('numpy', 'all'); // 검색에서만 채널 필터 생략
```

`defaults`의 repodata와 패키지 파일은 `https://repo.anaconda.com/pkgs/main/<subdir>/`에서 조회합니다. 버전·파일 목록 API에서는 공식 `main` 소유자를 사용하며, 선택한 채널은 패키지 메타데이터의 `defaults/<name>`으로 유지합니다. API 파일명이 `noarch/six-….conda`처럼 subdir를 포함해도 다운로드 URL에 subdir를 한 번만 붙입니다. 명시적인 `main`은 기존 `https://conda.anaconda.org/main` 채널로 유지하고, 다른 채널도 기존 주소를 사용합니다. URL 규칙은 [공유 Conda 유틸리티](shared-conda.md#채널-url-conda-channelts)를 참고하세요.

### Subdir 매핑

| OS + 아키텍처 | Subdir |
|---------------|--------|
| linux + x86_64 | linux-64 |
| linux + arm64/aarch64 | linux-aarch64 |
| macos + x86_64 | osx-64 |
| macos + arm64 | osx-arm64 |
| windows + x86_64 | win-64 |
| windows + arm64 | win-arm64 |

### 특징

- **repodata.json.zst 지원**: zstd 압축 파일 우선 사용 (대역폭 절약)
- **캐싱**: repodata 캐싱으로 중복 요청 방지; Worker 이름 인덱스에서 필요한 이름의 원시 후보만 조회하고 완성된 인덱스의 miss는 빈 결과로 처리. 정확한 버전·최고 build number 선택과 noarch fallback은 유지 ([조회 계약](shared-conda.md#이름-인덱스의-hitmiss와-호환-경로-187))
- **Python 버전 필터링**: CondaResolver에서 build 태그/의존성 조건에 맞는 파일을 선택하여 전달
- **noarch 지원**: 아키텍처 독립 패키지 자동 탐색
- **Anaconda API fallback**: repodata에서 찾지 못한 경우 API 파일 목록에서 후보 선택 (엄격한 대상 환경 해결은 resolver 사용)

### 타임아웃 및 재시도 설정

Anaconda API가 느린 경우를 대비하여 타임아웃과 재시도 로직이 구현되어 있습니다:

| 설정 | 값 | 설명 |
|------|-----|------|
| 기본 타임아웃 | 10분 (600,000ms) | HTTP 클라이언트 기본 타임아웃 |
| 검색 타임아웃 | 10분 (600,000ms) | `searchPackages` 메서드 전용 |
| 최대 재시도 | 2회 (최초 포함 3번 시도) | ECONNABORTED/ETIMEDOUT만 재시도 |
| 재시도 대기 | 1초, 2초 | 선형 대기 |

```typescript
// 재시도 로직 (searchPackages 내부 흐름)
const maxRetries = 2;
for (let attempt = 0; attempt <= maxRetries; attempt++) {
  try {
    const response = await this.client.get(`${this.apiUrl}/search`, {
      params: { name: query }, timeout: 600000,
    });
    // ...
  } catch (error) {
    if (axios.isAxiosError(error) &&
        (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT')) {
      // 마지막 시도에서는 throw; 남은 시도가 있을 때만 대기
      if (attempt >= maxRetries) throw error;
      await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
      continue;
    }
    throw error;
  }
}
```

### 사용 예시
```typescript
import { getCondaDownloader } from './core/downloaders/conda';
import { getCondaResolver } from './core/resolver/conda-resolver';

const downloader = getCondaDownloader();
const results = await downloader.searchPackages('numpy', 'conda-forge');
const resolution = await getCondaResolver().resolveDependencies('numpy', '1.26.0', {
  channel: 'conda-forge',
  pythonVersion: '3.12',
  targetPlatform: { system: 'Linux', machine: 'x86_64' },
});
const info = resolution.root.package;
const filePath = await downloader.downloadPackage(info, '/tmp/downloads');

// 다운로드 경로는 문자열이다. 체크섬은 PackageInfo metadata에서 확인한다.
const expectedMd5 = info.metadata?.checksum?.md5;
if (expectedMd5) await downloader.verifyChecksum(filePath, expectedMd5, 'md5');
```

---

## MavenDownloader

### 개요
- 목적: Maven Central 및 설정에 등록된 공개 Maven 저장소의 아티팩트 조회·다운로드
- 위치: `src/core/downloaders/maven.ts`
- artifact/POM 파일 저장과 진행률 이벤트 생성은 `BaseLanguageDownloader`가 담당하고, `MavenDownloader`는 `.m2` 상대 경로 계산과 SHA1 companion checksum 다운로드를 유지한다.

### 클래스 구조

| 메서드 | 파라미터 | 반환값 | 설명 |
|--------|----------|--------|------|
| `searchPackages` | query: string | Promise<PackageInfo[]> | Central 키워드·좌표 검색 또는 추가 저장소의 좌표 검색 |
| `getVersions` | packageName: string (groupId:artifactId) | Promise<string[]> | 아티팩트 버전 목록 조회 |
| `getPackageMetadata` | name: string, version: string | Promise<PackageInfo> | 아티팩트 메타데이터 조회 |
| `downloadPackage` | info: PackageInfo, destPath, onProgress?, _options? | Promise<string> | 아티팩트 다운로드 (jar, pom, 체크섬 포함) |
| `downloadPackageFiles` | info: PackageInfo, destPath, onProgress?, _options? | Promise<string[]> | 이번 다운로드에서 저장한 전체 파일 경로 반환 (첫 항목은 주 아티팩트) |
| `downloadArtifact` | groupId, artifactId, version, destPath, artifactType?, onProgress?, classifier? | Promise<string> | 특정 타입 아티팩트 다운로드 |
| `downloadPom` | groupId, artifactId, version, destPath | Promise<string> | POM 파일 다운로드 |
| `downloadSources` | groupId, artifactId, version, destPath | Promise<string> | 소스 JAR 다운로드 |
| `downloadJavadoc` | groupId, artifactId, version, destPath | Promise<string> | Javadoc JAR 다운로드 |
| `verifyChecksum` | filePath: string, expected: string | Promise<boolean> | shared checksum 유틸리티를 통한 SHA1 체크섬 검증 |

### 내부 메서드

| 메서드 | 설명 |
|--------|------|
| `buildDownloadUrl` | Maven 저장소 URL 생성 |
| `buildFileName` | 다운로드 파일명 생성 |
| `buildM2Path` | .m2 저장소 형식의 경로 생성 |
| `compareVersions` | Maven 버전 비교 |
| `parseCoordinates` (public) | GAV 좌표 파싱 (groupId:artifactId:version) |
| `downloadChecksumFile` (private) | 저장소의 `.sha1` companion 파일을 다운로드 |

### 아티팩트 타입

```typescript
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
```

### 타입별 확장자 매핑

| 타입 | 확장자 | 설명 |
|------|--------|------|
| jar, ejb, maven-plugin, bundle | .jar | JAR 파일 |
| pom | .pom | POM 파일만 |
| war | .war | 웹 애플리케이션 |
| ear | .ear | 엔터프라이즈 애플리케이션 |
| rar | .rar | 리소스 어댑터 |
| aar | .aar | Android 라이브러리 |
| hpi | .hpi | Jenkins 플러그인 |
| test-jar, sources, javadoc | .jar | Classifier로 구분 |

### POM-only 패키지 처리

BOM(Bill of Materials)이나 Parent POM처럼 실행 코드가 없는 패키지는 POM 파일만 다운로드:

의존성 포함 다운로드에서는 resolver가 선택된 패키지의 Parent POM과 import BOM도 `metadata.type: 'pom'` 항목으로 전달합니다. 사용자가 직접 고른 POM과 같은 POM-only 다운로드 경로를 사용하며, 해당 부모/BOM 이름의 JAR를 요청하지 않습니다. `dependencyManagement`에 나열된 사용하지 않는 라이브러리까지 다운로드하는 것은 아닙니다.

```typescript
// packaging이 'pom'이면 JAR 다운로드 스킵
const isPomOnly = artifactType === 'pom';
if (isPomOnly) {
  // POM 파일만 다운로드
}
```

### 완전 다운로드 (downloadPackage)

`downloadPackage` 메서드는 기본 JAR 아티팩트에 대해 다음 파일을 내려받습니다. 아티팩트 type이 다르면 확장자가 바뀌고 POM-only는 JAR를 생략합니다:

1. **JAR 파일** (`.jar`) - 컴파일된 바이트코드
2. **JAR 체크섬** (`.jar.sha1`) - JAR 무결성 검증용
3. **POM 파일** (`.pom`) - 프로젝트 메타데이터 및 의존성 정보
4. **POM 체크섬** (`.pom.sha1`) - POM 무결성 검증용

POM 파일은 모든 아티팩트에서 필수입니다. 일반 JAR를 받은 뒤라도 부속 POM 다운로드가 실패하면 해당 패키지는 실패로 처리합니다. `.sha1` companion 파일은 선택 사항이므로 조회 실패 후 계속할 수 있습니다. `_options`의 OS/아키텍처는 현재 사용하지 않으며 네이티브 classifier는 metadata에서 명시해야 합니다.

`downloadPackageFiles`는 실제 저장에 성공한 주 아티팩트, 부속 POM, 선택적 체크섬 경로를 한 번의 다운로드 결과로 반환합니다. 기존 `downloadPackage`는 같은 다운로드를 수행하고 첫 번째 경로만 반환하므로 기존 호출 계약을 유지합니다. CLI는 전체 경로를 압축기에 전달해 JAR만 포함되던 누락을 방지합니다. POM-only 항목이나 classifier가 있는 JAR에도 적용하며, 출력 디렉터리의 기존 파일을 검색해 결과에 추가하지 않습니다.

의존성 해결에 필요한 Parent/BOM의 조회 실패는 resolver의 실패로 전달됩니다. 모델 조회가 성공했더라도 이후 실제 POM 파일 저장이 실패하면 다운로드를 성공으로 반환하지 않습니다.

### 추가 Maven 저장소

`testMavenRepositoryConnection(url)`은 설정/추가 화면의 연결 테스트용입니다. URL 검증 후 입력한 주소만 조회하며 저장소 목록을 순회하지 않습니다. 성공/HTTP 상태와 사용자용 오류 메시지를 반환하고, 10초 제한 및 최대 5회 리디렉션을 적용합니다. 본문이 필요 없으므로 `decompress: false`로 자동 압축 해제를 끄고 응답 스트림은 헤더 수신 직후 닫습니다. 이 결과는 접속 확인이며 아티팩트 검색·형식 검증 결과가 아닙니다.

`searchPackages(query, repositoryUrl?)`, `getVersions(name, repositoryUrl?)`는 선택한 저장소를 조회합니다. 미지정 시 Maven Central을 사용하고, 외부 저장소에서는 `groupId:artifactId` 좌표와 `maven-metadata.xml`을 사용합니다. Electron/CLI에서 이 메서드를 공유합니다.

다운로드는 `PackageInfo.metadata.mavenRepository`(또는 직접 아티팩트 API의 `MavenDownloadOptions.repositoryUrl`)를 사용합니다. 미지정 시 Central만, 외부 저장소 지정 시 해당 저장소 다음 Central만 조회합니다. `settings.json.mavenRepositories`는 UI에서 선택할 주소록이며 코어 조회는 이 목록을 읽지 않습니다. 패키지별 저장소를 유지해 다른 패키지의 URL을 조회하지 않으며, 의존성 해결 세션의 캐시 키도 조회 저장소를 구분합니다.

다운로드는 같은 저장소의 SHA-1로 검증하며, 전달할 체크섬도 실제 저장된 파일과 일치하는 값만 포함합니다. 아티팩트 요청의 404/410, 서버·연결 오류는 다음 저장소로 진행하지만 취소·파일 쓰기·무결성 검증 오류는 즉시 실패합니다. 사용법과 제한은 [CLI 저장소 설정](cli.md#추가-maven-저장소)을 참고하세요.

실제 공개 저장소 검증은 아래 명령으로 실행합니다. 사용자 설정을 바꾸지 않고 패키지별 저장소 선택으로 Alfresco 저장소의 `com.ibm.db2.jcc:db2jcc4:10.1`을 검색·버전 조회·의존성 해결·다운로드하며 JAR/POM과 SHA-1을 확인합니다. 일반 테스트 실행에서는 외부 네트워크 테스트를 건너뜁니다.

```bash
DEPS_SMUGGLER_ALFRESCO_TEST=1 bash scripts/verify-worktree.sh src/core/downloaders/maven-alfresco.integration.test.ts
```

### Maven 다운로드 취소·일시정지

`downloadPackage`와 `downloadPackageFiles`는 선택적인 `MavenDownloadOptions`를 받습니다. Electron 다운로드 라우터는 세션의 `AbortSignal`과 일시정지 상태 콜백을 이 옵션으로 전달합니다.

```typescript
interface MavenDownloadOptions {
  signal?: AbortSignal;
  shouldPause?: () => boolean;
  targetOS?: string;
  targetArchitecture?: string;
}
```

제어 범위는 packaging 확인용 POM 조회, JAR/POM 본문과 SHA1 companion 조회·저장, 체크섬 검증 및 다음 파일로 넘어가기 전 대기까지입니다. 일시정지 중에도 네트워크·커널 버퍼에 일부 바이트가 도착할 수 있지만, pause gate 뒤의 디스크 쓰기와 진행률 보고는 멈춥니다. 작은 메타데이터 응답은 메모리 수신이 끝날 수 있으나, 다음 단계로 진행하거나 파일에 저장하기 전에는 일시정지 상태를 기다립니다. 재개하면 같은 파일의 전송과 검증을 이어갑니다. 취소·전송 오류가 발생하면 해당 요청과 writer를 정리하고 진행 중인 부분 파일을 삭제하며, 아직 시작하지 않은 다음 아티팩트나 최종 패키징으로 넘어가지 않습니다. 이미 완료된 이전 아티팩트의 보존 여부는 호출자의 작업 정리 정책에 따릅니다.

이 기능은 다운로더 내부에서 자동 재시도를 수행하지 않습니다. 사용자가 재시도를 선택하면 새 다운로드 작업이 시작됩니다. `downloadArtifact`, `downloadPom`, `downloadSources`, `downloadJavadoc`의 기존 호출은 옵션을 생략할 수 있어 기존 동작을 유지합니다.

부분 파일 정리는 writer가 파일을 연 뒤부터 적용합니다. 응답을 받기 전 실패하거나 쓰기 권한·기존 디렉터리 충돌로 파일을 열지 못한 경우에는 기존 경로의 데이터를 삭제하지 않습니다.

Resolver는 실제 의존성에서 발견한 모든 버전의 아티팩트와 부속 POM, 전이 의존성 및 필요한 Parent/BOM POM을 전달합니다. 다운로더는 각 type의 파일을 저장합니다. 예를 들어 Kryo 2.24.0과 2.21이 발견되면 두 버전의 JAR·POM과 하위 의존성을 함께 전달합니다. 이 파일들은 조회 캐시에만 남지 않고 압축물과 설치 스크립트의 대상 목록에 포함됩니다.

### .m2 저장소 구조 지원

Maven 아티팩트는 `.m2` 로컬 저장소 형식의 디렉토리 구조로 저장됩니다:

```
destPath/
├── com/
│   └── example/
│       └── my-library/
│           └── 1.0.0/
│               ├── my-library-1.0.0.jar
│               ├── my-library-1.0.0.jar.sha1
│               ├── my-library-1.0.0.pom
│               └── my-library-1.0.0.pom.sha1
```

이 구조는 Maven의 로컬 저장소 (`~/.m2/repository`)와 동일하여, 폐쇄망 환경에서 직접 로컬 저장소로 복사하여 사용할 수 있습니다.

Electron 다운로드 라우터는 위 `destPath`로 `packages/m2repo/`를 사용하고, 각 다운로드 항목의 주 아티팩트만 `packages/` 최상위에 복사합니다. 따라서 일반 JAR의 부속 POM은 `packages/m2repo/`에서 찾고, 별도 항목으로 수집된 Parent/BOM의 POM은 두 위치에서 찾을 수 있습니다. 예를 들어 Flink 1.20.5의 `flink-metrics` 부모 POM은 다음 경로에 저장됩니다.

```text
packages/m2repo/org/apache/flink/flink-metrics/1.20.5/flink-metrics-1.20.5.pom
packages/flink-metrics-1.20.5.pom
```

### 검색 결과 필드

GUI와 CLI는 Maven Central의 [공개 검색 API](https://central.sonatype.org/search/rest-api-guide/)를 사용합니다. [두 검색 주소](https://maven.apache.org/maven-indexer/search-backend-smo/apidocs/constant-values.html)는 색인 갱신 시점과 검색어 처리 방식이 달라 HTTP 200 응답에도 일부 좌표가 빠질 수 있습니다.

- 키워드는 `search.maven.org/solrsearch/select`에 먼저 요청하고 `central.sonatype.com/solrsearch/select`에서도 후보를 조회합니다. 첫 요청은 3초, 두 번째 요청은 기존 후보가 있으면 3초, 없으면 10초로 제한합니다.
- 영문자·숫자·밑줄로 시작하고 영문자·숫자·점·하이픈·밑줄만 포함하는 단어 중 하이픈이나 밑줄이 있는 경우 두 번째 검색에서 아티팩트 이름의 접두어를 사용합니다. 예를 들어 `opensearch-spark-35`는 `a:opensearch-spark-35*`로 조회해 Scala 버전이 붙은 후보를 찾습니다. 나머지 검색어는 그대로 전달합니다.
- 주소별로 최대 20건을 요청합니다. 두 목록에서 같은 `groupId:artifactId`는 버전 비교 결과가 더 높은 항목을 남깁니다. 버전은 `latestVersion` 또는 `v`를 사용합니다. 그룹이나 Scala 접미사가 다르면 별도 후보입니다. 검색어와의 관련도로 정렬한 다음 최대 20건을 반환합니다. 앱 사용 수는 공개 응답에 없어 표시하지 않습니다.
- `groupId:artifactId`는 저장소의 `maven-metadata.xml`에서 버전을 읽습니다. XML에 그룹이나 아티팩트가 명시된 경우 요청과 일치하는지 확인하고 `versioning/versions/version`만 읽습니다. [Maven 버전 정렬 규칙](https://maven.apache.org/pom.html#version-order-specification)에 따라 `RELEASE`·`Final`·`GA`를 정식판으로 취급합니다. 숫자 버전이 같으면 정식판이 RC·베타 등 사전 출시판보다 앞에 옵니다. 예를 들어 `1.0`과 `1.0.0`은 숫자 부분이 같으므로 `1.0-RC2`가 `1.0.0-RC1`보다 앞에 옵니다. Central은 버전별 결과를 반환합니다. 메타데이터 조회에서 복구 가능한 오류가 발생하면 두 검색 주소에 정확한 좌표로 버전을 조회합니다(최대 100건). 응답에 요청한 그룹·아티팩트와 다른 항목이 섞이거나 좌표가 빠지면 해당 응답을 거부합니다. 외부 저장소는 선택한 주소에서만 조회하고 첫 버전 한 건을 반환합니다.

```typescript
interface PackageInfo {
  name: string; // groupId:artifactId
  version: string;
  type: 'maven';
  metadata: { groupId: string; artifactId: string };
}
```

### 에러 처리

첫 요청이 HTTP 403·404·408·5xx, 연결 실패, 시간 초과, 잘못된 응답으로 실패하면 다음 검색 주소를 시도합니다. 총 건수가 양수인데 첫 페이지가 비어 있으면 잘못된 응답입니다. 첫 요청의 인증서 오류·요청 제한(429)은 즉시 전달합니다.

키워드는 첫 응답이 0건이어도 두 번째 주소를 조회합니다. 두 번째 요청이 실패하면 이미 받은 후보가 있을 때만 그 목록을 사용합니다. 취소는 부분 결과로 바꾸지 않습니다. 좌표별 버전 조회는 한 경로에서 정상 응답을 받으면 종료합니다. [검색 오류와 재시도](search-errors.md)에 오류 전달 방식을 정리했습니다.

### 사용 예시
```typescript
import { getMavenDownloader } from './core/downloaders/maven';

const downloader = getMavenDownloader();
const results = await downloader.searchPackages('spring-core');
// 예시 좌표를 직접 입력해 버전별 결과 조회
const versions = await downloader.searchPackages('org.springframework:spring-core');

// 아티팩트와 POM 및 조회 가능한 SHA1 companion 파일 다운로드
const result = await downloader.downloadPackage(
  { type: 'maven', name: 'org.springframework:spring-core', version: '5.3.0' },
  '/tmp/downloads'
);
// 다운로드된 파일 (.m2 구조):
// /tmp/downloads/org/springframework/spring-core/5.3.0/spring-core-5.3.0.jar
// /tmp/downloads/org/springframework/spring-core/5.3.0/spring-core-5.3.0.jar.sha1
// /tmp/downloads/org/springframework/spring-core/5.3.0/spring-core-5.3.0.pom
// /tmp/downloads/org/springframework/spring-core/5.3.0/spring-core-5.3.0.pom.sha1

// 특정 아티팩트만 다운로드
const artifactResult = await downloader.downloadArtifact(
  'org.springframework', 'spring-core', '5.3.0', '/tmp/downloads', 'jar'
);
```

---

## OS 패키지 다운로더 (OS Package Downloader)

### 개요
- 목적: Linux OS 패키지(rpm, deb, apk) 검색, 의존성 해결, 다운로드 및 패키징
- 위치: `src/core/downloaders/{yum,apt,apk}.ts`, `src/core/downloaders/os-shared/`
- 지원 패키지 관리자: YUM/RPM, APT/DEB, APK
- **상세 문서**: [OS 패키지 다운로더 문서](./os-package-downloader.md)

### 실행 클래스와 조합 경로

`YumDownloader`, `AptDownloader`, `ApkDownloader`는 `BaseOSDownloader`를 상속합니다. 공용 파일 전송은 backpressure가 적용된 스트림을 사용하며 writer 종료 뒤 검증하고 실패·취소 파일을 정리합니다([측정·검증](os-streaming-performance.md)). 검색과 의존성 해결은 `*DependencyResolver`, CLI 작업 조합은 `os-shared/cli-backend.ts`가 맡습니다. `OSPackageDownloader`는 `os-shared/types.ts`의 계약 인터페이스이며 생성 가능한 통합 클래스가 아닙니다.

| 소유 모듈 | 메서드 | 반환값 | 설명 |
|-----------|--------|--------|------|
| `*DependencyResolver` | `searchPackages(query, matchType?)` | `Promise<OSPackageSearchResult[]>` | 이름별 그룹 검색 |
| `BaseOSDependencyResolver` | `resolveDependencies(packages)` | OS 전용 `DependencyResolutionResult` | 의존성 해결 |
| `BaseOSDownloader` | `downloadPackage(pkg)` | `Promise<OSPackageDownloadResult>` | 단일 패키지 다운로드 |
| `BaseOSDownloader` | `downloadPackages(packages)` | `Promise<DownloadPackagesResult>` | 동시 다운로드 |
| `OsPackageCache` | `getStats()` / `invalidate()` | `CacheStats` / `Promise<void>` | 캐시 조회/삭제 |

### 패키지 관리자별 구현

| 클래스 | 패키지 관리자 | 파일 형식 | 메타데이터 |
|--------|--------------|----------|-----------|
| `YumDownloader` | yum/dnf | .rpm | repomd.xml, primary.xml.gz |
| `AptDownloader` | apt | .deb | Packages.gz, Release |
| `ApkDownloader` | apk | .apk | APKINDEX.tar.gz |

### 지원 배포판 (정적 저장소 프리셋)

| 패키지 관리자 | 배포판 |
|--------------|--------|
| YUM | CentOS 7, Rocky Linux 8/9, AlmaLinux 8/9 |
| APT | Ubuntu 20.04/22.04/24.04, Debian 11/12 |
| APK | Alpine Linux 3.18/3.19/3.20 |

### 주요 기능

- **의존성 자동 해결**: 현재 YUM/APT/APK는 저장소 메타데이터 파싱 사용
- **충돌 버전의 의존성**: 다운로드 대상으로 유지한 충돌 버전도 공통 BFS에서 하위 의존성과 추가 충돌을 탐색합니다. 큐·트리·충돌 병합은 다운로드 파일과 같은 이름·버전·RPM release·아키텍처 키를 사용해 릴리스별 의존성을 구분합니다. 단일 루트의 10,000개 처리 한도에 도달한 뒤 작업이 남으면 오류를 반환합니다.
- **메타데이터 캐싱**: LRU 캐시 + TTL 지원
- **검증**: GPGVerifier 주입 시 체크섬 검증 (실제 GPG 서명 검증은 미구현)
- **스크립트 생성**: bash/PowerShell 설치 스크립트
- **출력 패키징**: zip/tar.gz 아카이브, 로컬 저장소 구조

### 사용 예시

```typescript
import { searchOSPackages, downloadOSPackages } from './core/downloaders/os-shared/cli-backend';
import { getDistributionById } from './core/downloaders/os-shared/repositories';

const distribution = getDistributionById('rocky-9')!;
const common = {
  distribution,
  architecture: 'x86_64' as const,
  cacheDirectory: '/tmp/depssmuggler-os-cache',
  cacheEnabled: true,
  cacheMaxSize: 1024 * 1024, // 선택: 추정 메타데이터 크기 한도 (바이트)
};
const result = await searchOSPackages({ ...common, query: 'nginx', matchType: 'partial' });
const downloadResult = await downloadOSPackages({
  ...common,
  packageNames: ['nginx'],
  outputPath: '/tmp/packages.zip',
  outputType: 'archive',
  archiveFormat: 'zip',
  includeScripts: true,
  resolveDependencies: true,
  concurrency: 3,
});
```

---

## YumDownloader

### 개요
- 목적: YUM/RPM 패키지 검색 및 다운로드 (RHEL, CentOS, Rocky, AlmaLinux)
- 위치: `src/core/downloaders/yum.ts`
- Resolver: `src/core/resolver/yum-resolver.ts`
- Resolver와의 직접 경로 결합을 피하기 위해 parser 공유 경로는 `src/core/shared/yum-metadata-parser.ts`를 사용합니다.

### 클래스 구조

| 메서드 | 파라미터 | 반환값 | 설명 |
|--------|----------|--------|------|
| `constructor` | options: BaseDownloaderOptions | 인스턴스 | 배포판·저장소·출력 경로 설정 |
| `downloadPackages` | packages: OSPackageInfo[] | Promise<DownloadPackagesResult> | 다중 다운로드 (상속) |
| `downloadPackage` | pkg: OSPackageInfo | Promise<OSPackageDownloadResult> | RPM 단일 다운로드 (상속) |

### 메타데이터 파서 (YumMetadataParser)

primary gzip 해제·XML 파싱·패키지 변환은 Worker에서 수행하고 정규화된 목록만 반환합니다. `repomd.xml` 조회와 파싱은 기존 경로입니다. 취소·오류·수명·성능의 상세 범위는 [메타데이터 Worker](metadata-worker-performance.md)를 참고하세요.

| 메서드 | 설명 |
|--------|------|
| `parseRepomd()` | repomd.xml 파싱 |
| `parsePrimary(location)` | primary.xml.gz 파싱 |
| `searchPackages(query)` | 패키지 검색 |
| `getPackageVersions(name)` | 버전 목록 조회 |

YUM XML 파서는 표준 엔티티 디코딩을 유지하며 전체 치환 횟수와 DTD 선언·확장 크기에 유한한 제한을 적용합니다. 큰 Rocky primary XML의 정상 파싱과 한도 초과 오류를 함께 검증합니다. 로딩 실패는 resolver에서 검색·다운로드 호출자에게 전달하며, 상세 제한과 캐시 반영 규칙은 [OS 패키지 문서](os-package-downloader.md#메타데이터-파싱-yummetadataparser)를 참고하세요.

YUM 로컬 저장소는 선택된 모든 패키지의 다운로드 파일 정보와 일반 파일 여부를 복사 전에 확인합니다. `Packages/`가 일반 디렉터리가 아니거나 목적지가 일반 파일이 아닌 경우, 파일명이 충돌하는 경우에는 실패합니다. 생성 `primary`의 파일명·크기와 `primary`·`filelists`·`other`의 패키지 식별 체크섬은 실제 복사 파일을 기준으로 만듭니다. 자세한 실패 조건과 APT/APK 동작은 [OS 패키지 문서](os-package-downloader.md#osrepopackager)를 참고하세요.

### 타입 정의

| 타입 | 설명 |
|------|------|
| `RepomdInfo` | revision과 primary/filelists/other 위치 |
| `RepomdDataInfo` | location, checksum, timestamp 등 |
| `OSPackageInfo` | primary.xml에서 파싱한 패키지 정보 |
| `PackageDependency` | 정규화한 RPM 의존성 엔트리 |

---

## AptDownloader

### 개요
- 목적: APT/DEB 패키지 검색 및 다운로드 (Ubuntu, Debian)
- 위치: `src/core/downloaders/apt.ts`
- Resolver: `src/core/resolver/apt-resolver.ts`
- Resolver와의 직접 경로 결합을 피하기 위해 parser 공유 경로는 `src/core/shared/apt-metadata-parser.ts`를 사용합니다.

### 클래스 구조

| 메서드 | 파라미터 | 반환값 | 설명 |
|--------|----------|--------|------|
| `constructor` | options: BaseDownloaderOptions | 인스턴스 | 배포판·저장소·출력 경로 설정 |
| `downloadPackages` | packages: OSPackageInfo[] | Promise<DownloadPackagesResult> | 다중 다운로드 (상속) |
| `downloadPackage` | pkg: OSPackageInfo | Promise<OSPackageDownloadResult> | DEB 단일 다운로드 (상속) |

### 메타데이터 파서 (AptMetadataParser)

| 메서드 | 설명 |
|--------|------|
| `parseRelease()` | Release 파일 파싱 (저장소 정보) |
| `parsePackages()` | Packages.gz 파싱 |
| `searchPackages(query)` | 패키지 검색 |
| `getPackageVersions(name)` | 버전 목록 조회 |
| `parseDebControlFields(content)` (private) | Debian Control 형식 파싱 |
| `parseDebDepends(depends)` (private) | Depends 필드 파싱 |

파서는 기존 resolver용 정보와 함께 JSON 객체 `aptControlFields`에 수신한 `Packages`의 Control 값을 보존합니다. APT 저장소를 다시 생성할 때 정확한 의존성 연산자·대안, `Pre-Depends`, `Provides`, 충돌·대체 조건, `Multi-Arch`, 설치 크기와 수신한 설명을 이 값에서 가져옵니다. 상위 저장소가 설명 요약만 제공하면 요약을 유지하며 긴 설명을 별도로 가져오지는 않습니다. 다운로드 파일명·크기·SHA256은 로컬 파일 기준으로 다시 계산합니다. APT resolver의 스키마 1 캐시는 원본 필드를 유지하며, 이전 배열 캐시는 다시 파싱합니다.

### 지원 배포판

- Ubuntu 20.04 LTS (Focal)
- Ubuntu 22.04 LTS (Jammy)
- Ubuntu 24.04 LTS (Noble)
- Debian 11 (Bullseye)
- Debian 12 (Bookworm)

### 사용 예시

```typescript
import { AptDependencyResolver } from './core/resolver/apt-resolver';
import { getDistributionById } from './core/downloaders/os-shared/repositories';

const distribution = getDistributionById('ubuntu-22.04')!;
const resolver = new AptDependencyResolver({
  distribution, architecture: 'amd64', repositories: distribution.defaultRepos,
  includeOptional: false, includeRecommends: false,
});
const results = await resolver.searchPackages('nginx', 'exact');
const versions = results[0]?.versions ?? [];
```

---

## ApkDownloader

### 개요
- 목적: APK 패키지 검색 및 다운로드 (Alpine Linux)
- 위치: `src/core/downloaders/apk.ts`
- Resolver: `src/core/resolver/apk-resolver.ts`
- Resolver와의 직접 경로 결합을 피하기 위해 parser 공유 경로는 `src/core/shared/apk-metadata-parser.ts`를 사용합니다.

### 클래스 구조

| 메서드 | 파라미터 | 반환값 | 설명 |
|--------|----------|--------|------|
| `constructor` | options: BaseDownloaderOptions | 인스턴스 | 배포판·저장소·출력 경로 설정 |
| `downloadPackages` | packages: OSPackageInfo[] | Promise<DownloadPackagesResult> | 다중 다운로드 (상속) |
| `downloadPackage` | pkg: OSPackageInfo | Promise<OSPackageDownloadResult> | APK 단일 다운로드 (상속) |

### 메타데이터 파서 (ApkMetadataParser)

APKINDEX의 `D:`에 있는 `so:`, `cmd:`, `pc:` capability를 버전 조건과 함께 보존합니다. Resolver가 `p:` provides와 매칭해 실제 제공 APK를 다운로드 목록에 포함하며, 제공자 누락·버전 불일치는 unresolved로 전달합니다. 상세 비교 규칙은 [APK Resolver](resolvers.md#apkresolver)를 참고하세요.

원본 필드는 JSON으로 저장 가능한 `OSPackageInfo.apkIndexFields`에도 유지합니다. 저장소 생성은 이 원본의 `D:` 연산자(`~`, `!` 포함), 버전이 있는 `p:`, 체크섬 `C:`, 설치 크기 `I:` 등을 사용합니다. Resolver가 사용하는 정규화된 의존성과 원본 출력 필드는 구분되며, 원본 보존이 resolver의 버전 비교 규칙을 확장하지는 않습니다. APK 파싱 캐시는 스키마 2를 사용하여 원본 필드가 없는 이전 결과를 다시 조회합니다.

| 메서드 | 설명 |
|--------|------|
| `parseIndex()` | APKINDEX.tar.gz 파싱 |
| `searchPackages(query)` | 패키지 검색 |
| `getPackageVersions(name)` | 버전 목록 조회 |
| `parseApkEntry(entry)` (private) | APK 엔트리 파싱 |
| `parseApkDepends(depends)` (private) | 의존성 필드 파싱 |

### APKINDEX 필드

| 필드 | 설명 |
|------|------|
| `P` | Package name |
| `V` | Version |
| `A` | Architecture |
| `D` | Dependencies |
| `S` | APK 파일 크기 (바이트); 저장소 출력은 실제 전달 파일 기준 |
| `I` | 설치 크기 (바이트); APK 파일 크기와 구분 |
| `p` | Provides |
| `C` | 패키지 식별 체크섬; `Q1` + SHA1 Base64 등 APKINDEX 표기 |
| `T` | Description |

### 지원 배포판

- Alpine Linux 3.18
- Alpine Linux 3.19
- Alpine Linux 3.20

동적 배포판 조회는 추가 버전을 보여줄 수 있지만 실제 저장소 프리셋은 별도입니다. `getAptDownloader()`/`getApkDownloader()`를 처음 호출할 때는 `BaseDownloaderOptions`가 필요합니다.

### 사용 예시

```typescript
import { ApkDependencyResolver } from './core/resolver/apk-resolver';
import { getDistributionById } from './core/downloaders/os-shared/repositories';

const distribution = getDistributionById('alpine-3.20')!;
const resolver = new ApkDependencyResolver({
  distribution, architecture: 'x86_64', repositories: distribution.defaultRepos,
  includeOptional: false, includeRecommends: false,
});
const results = await resolver.searchPackages('nginx', 'exact');
const versions = results[0]?.versions ?? [];
```

---

## NpmDownloader

### 개요
- 목적: npm 패키지 검색 및 다운로드
- 위치: `src/core/downloaders/npm.ts`
- 버전 스펙 해석과 packument 조회는 `src/core/shared/npm-version-resolver.ts`를 재사용한다.
- tarball 저장과 진행률 이벤트 생성은 `BaseLanguageDownloader`가 담당하고, `NpmDownloader`는 packument 해석과 integrity/sha1 검증 기준을 제공한다.
- SRI는 저장 writer 종료 뒤 파일을 `ssri.checkStream`으로 검증한다. integrity가 있을 때 SHA1을 중복 실행하지 않으며 알고리즘/복수 해시 선택, 오류 시 false와 실패 파일 삭제를 유지한다. reader 종료를 기다린 뒤 반환한다. [계약·메모리/응답성 측정](npm-integrity-performance.md)을 참고한다.
- `downloadPackage()`는 파일 저장과 제공된 무결성 검증이 성공한 뒤 전달받은 `PackageInfo`의 `version`을 실제 선택한 버전으로 갱신하고 조회한 메타데이터를 병합한다. 기존 객체·이름·타입·아키텍처와 별도 호출자 메타데이터는 유지하며, 다운로드 URL과 체크섬은 실제 받은 패키지 기준으로 반영한다. 다운로드나 무결성 검증에 실패하면 입력 정보는 갱신하지 않는다.

### 클래스 구조

| 메서드 | 파라미터 | 반환값 | 설명 |
|--------|----------|--------|------|
| `searchPackages` | query: string, size?: number | Promise<PackageInfo[]> | npm Registry에서 패키지 검색 |
| `getVersions` | packageName: string | Promise<string[]> | 패키지 버전 목록 조회 |
| `getPackageMetadata` | name: string, version: string | Promise<PackageInfo> | 패키지 메타데이터 조회 |
| `downloadPackage` | info: PackageInfo, destPath: string, onProgress? | Promise<string> | tarball 다운로드 |
| `downloadTarball` | tarballUrl, destPath, integrity?, onProgress? | Promise<string> | tarball 직접 다운로드 |
| `getDistTags` | packageName: string | Promise<Record<string, string>> | dist-tags 조회 (latest 등) |
| `getPackageVersion` | name: string, version: string | Promise<NpmPackageVersion \| null> | 특정 버전 정보 조회 |
| `verifyIntegrity` | filePath: string, integrity: string | Promise<boolean> | SRI 무결성 검증 |
| `verifyShasum` | filePath: string, shasum: string | Promise<boolean> | SHA1 체크섬 검증 |
| `clearCache` | - | void | packument 캐시 초기화 |

### 내부 모듈과 속성

버전 선택은 `src/core/shared/npm-version-resolver.ts`의 `NpmVersionResolver`에 위임합니다. packument는 `npm-cache.ts`가 보관하며 downloader 자체의 `packumentCache`나 `satisfiesCaret`/`satisfiesTilde` 메서드는 없습니다.

| 속성 | 타입 | 설명 |
|------|------|------|
| `type` | 'npm' | 패키지 타입 |
| `searchUrl` | string | 검색 API URL (생성자에서 설정 가능) |
| `client` | AxiosInstance | HTTP 클라이언트 |
| `versionResolver` | NpmVersionResolver | registry URL, packument 조회, 버전 해석 |

`new NpmDownloader(registryUrl?, searchUrl?)`로 저장소/검색 URL을 설정할 수 있습니다. `searchPackages(query, size = 20)`은 기본 20개를 요청합니다.

### 버전 범위 지원

```typescript
// 지원되는 버전 범위 형식
'^1.2.3'    // ^: 호환되는 변경 (1.x.x)
'~1.2.3'    // ~: 패치 수준 변경 (1.2.x)
'>=1.0.0'   // 이상
'<2.0.0'    // 미만
'>=1.0 <2.0' // 범위
'1.2.3'     // 정확히 일치
'*'         // 모든 버전
'latest'    // 최신 버전
```

### 사용 예시

```typescript
import { getNpmDownloader } from './core/downloaders/npm';

const downloader = getNpmDownloader();

// 패키지 검색
const results = await downloader.searchPackages('express');

// 버전 목록 조회
const versions = await downloader.getVersions('lodash');

// 패키지 다운로드: 반환값은 경로 문자열
const info = await downloader.getPackageMetadata('lodash', '4.17.21');
const filePath = await downloader.downloadPackage(info, '/tmp/downloads');
console.log(filePath); // '/tmp/downloads/lodash-4.17.21.tgz'

const integrity = info.metadata?.checksum?.sha512;
if (integrity) await downloader.verifyIntegrity(filePath, integrity);
```

### 특징

- **Packument 캐싱**: 전체 패키지 메타데이터 캐싱으로 중복 요청 방지
- **SRI 검증**: Subresource Integrity 해시 검증 지원
- **semver 호환**: npm의 버전 범위 문법 지원 (^, ~, >=, < 등)
- **dist-tags**: latest, next, beta 등 태그 지원

---

## DockerDownloader

### 개요
- 목적: Docker 이미지 검색 및 다운로드
- 위치: `src/core/downloaders/docker.ts`
- **다중 레지스트리 지원**: Docker Hub, GitHub Container Registry, Amazon ECR Public, Quay.io, 커스텀 레지스트리

### 클래스 구조

| 메서드 | 파라미터 | 반환값 | 설명 |
|--------|----------|--------|------|
| `searchPackages` | query: string, registry?: string | Promise<PackageInfo[]> | 레지스트리에서 이미지 검색 |
| `getVersions` | imageName: string, registry?: string | Promise<string[]> | 이미지 태그 목록 조회 |
| `getPackageMetadata` | name: string, version: string | Promise<PackageInfo> | 현재 Docker Hub 경로의 메타데이터 조회 |
| `downloadPackage` | info: PackageInfo, destPath: string, onProgress?, options? | Promise<string> | 이미지 다운로드 (레지스트리 자동 추출) |
| `downloadImage` | name, tag, arch, destDir, onProgress?, registry?, options? | Promise<string> | 이미지 다운로드 (tar 파일 생성) |

### 내부 협력 모듈의 함수

이 함수들은 `DockerDownloader`의 직접 메서드가 아니라 `docker-utils.ts`, `DockerAuthClient`, `DockerCatalogCache`에 있습니다.

| 함수/메서드 | 설명 |
|--------|------|
| `extractRegistry` | 전체 이미지명에서 레지스트리와 이미지 이름 분리 |
| `parseImageName` | 레지스트리 제외 후 namespace/repo 분리 |
| `getRegistryConfig` | 레지스트리별 설정 조회 |
| `getTokenForRegistry` | 레지스트리별 인증 토큰 획득 |
| `getCachedCatalog` | 캐시된 저장소 카탈로그 조회 |
| `calculateSha256` | SHA256 체크섬 계산 |

### 지원 레지스트리

| 레지스트리 타입 | 설명 | URL 패턴 |
|----------------|------|----------|
| `docker.io` | Docker Hub (기본) | registry-1.docker.io |
| `ghcr.io` | GitHub Container Registry | ghcr.io |
| `ecr` | Amazon ECR Public | public.ecr.aws |
| `quay.io` | Red Hat Quay.io | quay.io |
| `custom` | 사용자 정의 레지스트리 | 사용자 입력 |

공개 pull용 토큰/익명 접근을 구현하며 사용자 자격 증명 기반 private registry 인증은 없습니다. `getPackageMetadata()`는 Docker Hub에 고정되어 있으므로 추가 레지스트리의 메타데이터 조회까지 동일하게 지원한다고 가정하면 안 됩니다. 멀티 아키텍처 매니페스트 선택은 Linux 이미지를 대상으로 합니다.

### 레지스트리 타입 정의

```typescript
type RegistryType = 'docker.io' | 'ghcr.io' | 'ecr' | 'quay.io' | 'custom';

interface RegistryConfig {
  authUrl: string;      // 인증 URL
  registryUrl: string;  // Registry API URL
  service: string;      // 서비스 이름
  hubUrl?: string;      // 검색용 Hub URL (Docker Hub만 해당)
}
```

### 레지스트리별 설정

```typescript
const REGISTRY_CONFIGS: Record<string, RegistryConfig> = {
  'docker.io': {
    authUrl: 'https://auth.docker.io',
    registryUrl: 'https://registry-1.docker.io/v2',
    service: 'registry.docker.io',
    hubUrl: 'https://hub.docker.com/v2',
  },
  'ghcr.io': {
    authUrl: 'https://ghcr.io/token',
    registryUrl: 'https://ghcr.io/v2',
    service: 'ghcr.io',
  },
  'ecr': {
    authUrl: 'https://public.ecr.aws/token',
    registryUrl: 'https://public.ecr.aws/v2',
    service: 'public.ecr.aws',
  },
  'quay.io': {
    authUrl: 'https://quay.io/v2/auth',
    registryUrl: 'https://quay.io/v2',
    service: 'quay.io',
  },
};
```

### 아키텍처 매핑
```typescript
const ARCH_MAP: Record<Architecture, DockerPlatform> = {
  x86_64: { architecture: 'amd64' }, amd64: { architecture: 'amd64' },
  arm64: { architecture: 'arm64' }, aarch64: { architecture: 'arm64' },
  i386: { architecture: '386' }, i686: { architecture: '386' },
  '386': { architecture: '386' }, 'arm/v7': { architecture: 'arm', variant: 'v7' },
  noarch: { architecture: 'amd64' }, all: { architecture: 'amd64' },
};
```

### 내부 캐싱

- **토큰 캐시**: 레지스트리별 인증 토큰 캐싱 (만료 시 자동 갱신)
- **레지스트리 설정 캐시**: 커스텀 레지스트리 설정 캐싱
- **카탈로그 캐시**: 커스텀 레지스트리의 저장소 목록 캐싱 (기본 TTL: 1시간)

### 검색 동작

레지스트리별로 다른 검색 전략을 사용:

| 레지스트리 | 검색 방법 | API 엔드포인트 | 비고 |
|-----------|----------|---------------|------|
| **Docker Hub** | Search API | `/search/repositories/` | 공식 검색 API 지원 |
| **Quay.io** | Find API | `/api/v1/find/repositories` | 공개 저장소만 검색 가능 |
| **ghcr.io** | 미지원 | - | 정확한 이미지명 직접 입력 필요 |
| **ECR Public** | 미지원 | - | 정확한 이미지명 직접 입력 필요 |
| **커스텀** | 카탈로그 | `/_catalog` | 캐시된 저장소 목록 필터링 |

#### 검색 미지원 레지스트리 처리

ghcr.io, ECR 등 공개 검색 API가 없는 레지스트리의 경우:
- 입력한 검색어를 이미지 이름으로 제안
- 사용자가 정확한 이미지명을 알고 있어야 함
- 예: `ghcr.io/owner/image-name` 형식으로 직접 입력

### 이미지 이름 형식

검색 결과의 이미지 이름은 항상 **레지스트리를 포함**한 형식으로 반환됩니다:

```typescript
// 검색 결과 예시
'docker.io/nginx'             // Hub API의 repo_name에 registry를 붙임; namespace 생략 가능
'docker.io/bitnami/redis'     // Docker Hub 사용자 이미지
'quay.io/coreos/etcd'         // Quay.io 이미지
'ghcr.io/owner/image'         // GitHub Container Registry
```

이 형식을 통해 사용자가 어느 레지스트리의 이미지인지 명확히 알 수 있습니다.

### 레지스트리 자동 추출

`downloadPackage` 및 `getVersions` 메서드는 이미지 이름에서 레지스트리를 자동 추출합니다:

```typescript
// 내부 extractRegistry 로직
function extractRegistry(fullName: string): { registry: string | null; imageName: string } {
  const knownRegistries = ['docker.io', 'quay.io', 'ghcr.io', 'gcr.io', 'public.ecr.aws'];
  const parts = fullName.split('/');

  if (parts.length > 1) {
    const firstPart = parts[0];
    // 알려진 레지스트리거나 점(.)이 포함된 경우 레지스트리로 간주
    if (knownRegistries.includes(firstPart) || firstPart.includes('.')) {
      return { registry: firstPart, imageName: parts.slice(1).join('/') };
    }
  }
  return { registry: null, imageName: fullName };
}

// 사용 예시
extractRegistry('docker.io/library/nginx')  // { registry: 'docker.io', imageName: 'library/nginx' }
extractRegistry('quay.io/coreos/etcd')      // { registry: 'quay.io', imageName: 'coreos/etcd' }
extractRegistry('nginx')                     // { registry: null, imageName: 'nginx' }
```

이를 통해 `downloadPackage` 호출 시 별도로 레지스트리를 지정하지 않아도 이름에서 자동 추출됩니다:

```typescript
// 레지스트리 명시 불필요
await downloader.downloadPackage({
  type: 'docker',
  name: 'quay.io/coreos/etcd',  // 레지스트리 포함된 이름
  version: 'v3.5.0',
  arch: 'amd64',
}, '/tmp/images');
```

### 타입 정의

| 타입 | 설명 |
|------|------|
| `RegistryType` | 레지스트리 타입 열거 |
| `RegistryConfig` | 레지스트리 설정 인터페이스 |
| `CatalogCacheStatus` | 레지스트리별 카탈로그 상태 (docker-catalog-cache.ts) |
| `TokenResponse` | Docker Registry 인증 토큰 |
| `DockerManifest` | 이미지 매니페스트 |
| `DockerSearchResult` | 검색 결과 항목 |
| `DockerSearchResponse` | 검색 응답 전체 |
| `DockerTag` | 태그 정보 |
| `DockerTagsResponse` | 태그 목록 응답 |

### 사용 예시

```typescript
import { getDockerDownloader } from './core/downloaders/docker';

const downloader = getDockerDownloader();

// Docker Hub 검색 (기본)
const hubResults = await downloader.searchPackages('nginx');

// GitHub Container Registry는 정확한 이름 후보만 제안한다.
const ghcrResults = await downloader.searchPackages('owner/image', 'ghcr.io');

// Quay.io에서 태그 조회
const quayTags = await downloader.getVersions('prometheus/prometheus', 'quay.io');

// 이미지 다운로드 (진행률 콜백 포함)
const tarPath = await downloader.downloadImage(
  'nginx',
  'latest',
  'amd64',
  '/tmp/images',
  (progress) => console.log(`${progress.progress}%`),
  'docker.io'
);
```

직접 `downloadImage()`를 호출할 때는 registry 인수를 전달해야 하며, 이름의 레지스트리를 자동 선택하는 것은 `downloadPackage()` 경로입니다. tar 출력 파일명은 `<repo>-<tag>.tar`이고 내부 `manifest.json`에는 원래 registry/namespace 태그를 기록합니다.

### Docker 다운로드 취소·일시정지

`downloadPackage`와 `downloadImage`는 기존 인자 뒤에 선택적인 다운로드 제어 옵션을 받습니다. 기존 진행률 콜백과 registry 인자의 위치는 유지됩니다.

```typescript
interface DownloadControlOptions {
  signal?: AbortSignal;
  shouldPause?: () => boolean;
}

await downloader.downloadImage(
  'library/nginx',
  'latest',
  'amd64',
  '/tmp/images',
  onProgress,
  'docker.io',
  { signal: controller.signal, shouldPause: () => isPaused }
);
```

제어 옵션은 인증·manifest 조회와 config/blob 전송 경계에 전달됩니다. 일시정지 중에는 네트워크와 stream buffer에 일부 바이트가 도착할 수 있지만, pause gate 뒤의 디스크 쓰기와 진행률 보고는 멈춥니다. 재개하면 현재 blob을 이어서 체크섬 검증합니다. 취소·전송 오류가 발생하면 활성 HTTP 요청과 writer를 정리하고 writer가 실제로 열린 경우에만 진행 중인 부분 파일을 삭제합니다. 열리지 않은 기존 대상 파일은 삭제하지 않습니다. config와 layer는 순서대로 처리하며 취소 뒤 다음 blob이나 최종 tar 패키징으로 진행하지 않습니다.

이미지 작업 디렉터리와 tar 임시 파일은 다운로드별로 고유하게 생성됩니다. tar 생성이 시작된 뒤 취소되면 native tar 작업이 정리될 때까지 기다린 후 완료 전 publish를 막고 임시 파일을 정리합니다. tar 쓰기 자체가 즉시 중단된다고 가정하지 않습니다.

인증 응답을 받은 뒤 일시정지한 시간도 토큰 유효기간에 포함합니다. 재개 시 이미 만료된 인증 응답은 사용하거나 캐시하지 않고 새 토큰을 요청합니다. 각 manifest·config·layer 요청 직전에 인증 캐시를 다시 확인하므로, 레이어 전송 중 오래 일시정지한 뒤 다음 레이어를 요청할 때도 갱신된 토큰을 사용합니다.

### 기술적 주의사항

#### fs 모듈 분리 사용

Vite 번들링 환경에서 `fs-extra`의 스트림 메서드(`createWriteStream`, `createReadStream`)가 정상 동작하지 않는 ESM 호환성 문제가 있음:

```typescript
// 문제: fs-extra 네임스페이스 import 시 스트림 메서드 누락
import * as fs from 'fs-extra';
fs.createWriteStream(path);  // ❌ 오류 발생

// 해결: Node.js 기본 fs 모듈을 별도로 import
import * as fsNative from 'fs';
import * as fs from 'fs-extra';

fsNative.createWriteStream(path);  // ✅ 정상 동작
fs.ensureDir(dir);  // ✅ fs-extra 메서드는 그대로 사용
```

#### 에러 로깅 개선

Error 객체는 JSON 직렬화 시 빈 객체(`{}`)로 변환되므로, 명시적으로 메시지와 스택을 추출:

```typescript
try {
  // 이미지 다운로드 실행
} catch (error) {
  const errorMessage = error instanceof Error ? error.message : String(error);
  const errorStack = error instanceof Error ? error.stack : undefined;
  logger.error('Docker 이미지 다운로드 실패', {
    repository, tag, arch, registry,
    errorMessage,
    errorStack,
  });
}
```

---

## 공통 인터페이스

pip·Conda·Maven·npm·Docker는 다음 `IDownloader`를 구현합니다 (`src/types/interfaces.ts`). OS 다운로더는 별도의 `BaseOSDownloader` 계약을 사용합니다.

```typescript
interface IDownloader {
  readonly type: PackageType;
  searchPackages(query: string): Promise<PackageInfo[]>;
  getVersions(packageName: string): Promise<string[]>;
  getPackageMetadata(name: string, version: string): Promise<PackageInfo>;
  downloadPackage(
    info: PackageInfo,
    destPath: string,
    onProgress?: (progress: DownloadProgressEvent) => void
  ): Promise<string>;
  downloadPackageFiles?(
    info: PackageInfo,
    destPath: string,
    onProgress?: (progress: DownloadProgressEvent) => void
  ): Promise<string[]>;
  verifyChecksum?(filePath: string, expected: string): Promise<boolean>;
}
```

`downloadPackageFiles`는 여러 파일을 생성하는 다운로더가 선택적으로 구현합니다. CLI 다운로드 매니저는 이 메서드가 있으면 전체 파일 목록을 사용하고, 없으면 기존 `downloadPackage`의 단일 파일 경로를 사용합니다. 두 메서드를 함께 호출해 중복 다운로드하지 않습니다.

---

## 관련 문서
- [아키텍처 개요](./architecture-overview.md)
- [Resolver 문서](./resolvers.md)
- [Shared Utilities 문서](./shared-utilities.md)
- [테스트 구조](./testing.md)
- [npm 의존성 해결 알고리즘](./npm-dependency-resolution.md)
- [Maven 의존성 해결 알고리즘](./maven-dependency-resolution.md)
- [OS 패키지 다운로더](./os-package-downloader.md)
