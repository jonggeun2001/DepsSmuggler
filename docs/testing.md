# 테스트

## 개요

이 저장소는 Vitest 기반 단위/통합 테스트와 Playwright 기반 기본 E2E 회귀 세트를 함께 운용합니다. CI는 GitHub Actions에서 테스트·빌드·CLI 스모크, 린트, 타입 체크, Playwright E2E, 커버리지를 별도 잡으로 실행합니다. 고정된 Playwright 1.57.0은 Ubuntu 26.04에서 Chromium 의존성을 설치할 수 없어 E2E 작업은 Ubuntu 24.04에서 실행합니다. Linux 테스트·빌드 작업도 Ubuntu 24.04를 사용합니다. Ubuntu 26.04에서 네이티브 Docker 테스트의 이미지 ID가 예상한 설정 파일 다이제스트와 달라져, 검증 조건을 유지하고 이전에 통과한 실행 환경을 지정했습니다.

## 로컬 검증 명령

추가 CA 검증은 `root-ca-store.test.ts`, `root-ca.integration.test.ts`, `root-ca-handlers.test.ts`, `RootCaSettingsSection.test.tsx`로 구성합니다. CLI 통합 테스트는 실제 로컬 TLS 서버와 새 프로세스를 사용해 등록 전/후 및 해제 후의 신뢰, 기존 환경·OpenSSL CA 보존, Axios/HTTPS/fetch와 CLI 재실행을 확인합니다. `main-lifecycle.test.ts`는 CA 적용과 사전 조회의 순서도 검증합니다. Node 22.23.4/24.22.1 runtime-contract에도 포함합니다. [상세 실행 방법](root-ca.md#검증)

`package.json`의 `engines.node`는 `^22.23.4 || ^24.22.1`, `packageManager`는 `npm@11.8.0`입니다. 테스트·릴리스 CI는 Node 24.22.1과 npm 11.8.0을 사용하며, 별도 runtime-contract 잡은 Node 22.23.4와 24.22.1에서 의존성 설치와 실제 CLI/CJS·ESM 경계를 검사합니다. Node 22 타입을 기준으로 컴파일합니다. 전체 도구의 최소 조건과 Electron 내장 Node의 차이는 [런타임 지원 정책](runtime-support.md)에 정리했습니다.

```bash
# 표준 worktree 검증 진입점
bash scripts/ensure_verify_worktree.sh "$PWD"
bash scripts/verify-worktree.sh

# 단위 테스트
npm run test

# 통합 테스트 포함
INTEGRATION_TEST=true npm run test

# 커버리지
npm run test:coverage

# 린트/타입 체크
npm run lint
npx tsc --noEmit
npx tsc --noEmit -p tsconfig.electron.json
npm run typecheck:tests

# 보안/의존성 점검
npm audit
```

`scripts/verify-worktree.sh`는 현재 저장소의 `scripts.test` 계약을 그대로 호출하는 얇은 래퍼이며, worktree에서 공통 검증 진입점으로 사용합니다. 현재 자동 생성 범위는 `test`만 포함하고 `lint`/`typecheck`는 별도 명령으로 유지합니다.

CLI 버전 회귀 테스트(`src/cli/version.integration.test.ts`)는 실제 하위 프로세스를 사용해 `npm run cli -- --version`과 `-v`, 빌드 후 `dist/src/cli/index.js`, 그리고 `dist/package.json`에 버전이 없는 설치 레이아웃을 확인합니다. 모든 진입점은 루트 `package.json`의 버전을 출력해야 하며, 테스트가 임시 빌드 산출물을 생성하므로 저장소의 추적 파일은 변경하지 않습니다.

`INTEGRATION_TEST=true` 표기는 POSIX shell 예시입니다. PowerShell에서는 `$env:INTEGRATION_TEST='true'`를 지정한 뒤 `npm run test`를 실행합니다. 이 환경 변수는 외부 저장소 호출을 활성화하므로 기본 mock 테스트 실행과 구분합니다.

운영 설정 두 개와 `tsconfig.tests.json` 모두 `strict`, `noUnusedLocals`, `noUnusedParameters`를 활성화합니다. 죽은 코드·미사용 인수 정리 후 재유입을 검사하며, 외부 호출 규약을 유지할 인수에는 `_` 접두어를 붙입니다. `retry-utils.test.ts`는 `unknown` 오류 처리에서도 HTTP 상태 코드·타임아웃 판정과 비정형 값의 기존 결과가 유지되는지 확인합니다.

### 테스트 타입 검사

Vitest는 TypeScript를 실행할 수 있는 코드로 변환하지만 mock·fixture의 정적 타입 일치를 보장하지 않습니다. `npm run typecheck:tests`를 runtime 테스트와 별도로 실행합니다. 일반 CI의 Type Check 잡과 릴리스 CI의 테스트 잡 모두 이 명령을 필수 단계로 사용합니다.

`tsconfig.tests.json`은 `src/`, `electron/`, `tests/`의 모든 `.ts`·`.tsx`를 포함합니다. 구현 옆 test/spec, `src/test-utils`, `tests/unit` 및 Playwright E2E도 대상이며, 조건부로 실행을 건너뛰는 네트워크·네이티브 테스트 역시 타입 검사합니다. 제외하는 경로는 `node_modules`, `dist`, `build`뿐입니다. JavaScript·CJS·MJS 스크립트는 이 TypeScript 검사 대상이 아니며 기존 runtime 테스트에서 실행합니다. 루트 도구 설정 파일은 테스트 소스 include 범위 밖입니다.

테스트 설정은 Node 22/24와 DOM 테스트가 사용하는 `ES2022`/`DOM` lib, Node·Vitest globals를 선언하며 `noEmit`으로 출력하지 않습니다. 운영 빌드의 ES2020/CJS 출력 계약은 바꾸지 않습니다. 불필요한 declaration 출력을 끄고, 외부 `.d.ts`의 `skipLibCheck`는 기존 운영 설정 값을 상속합니다.

fixture는 실제 DTO와 함수 인수를 기준으로 작성하고, 부분 mock은 소비자가 사용하는 public 메서드만 가진 인터페이스로 표현합니다. 타입 오류를 `any`, 광범위한 단언, 파일 제외로 숨기지 않습니다. 의도적인 잘못된 입력 테스트가 필요하면 해당 입력에만 이유를 적은 `@ts-expect-error`를 사용해 오류가 더 이상 발생하지 않을 때도 검사가 실패하게 합니다.

검사 자체를 검증하려면 임시 `tests/unit/typecheck-probe.test.ts`에 `export const probe: number = 'invalid';`를 넣어 `npm run typecheck:tests`가 실패하는지 확인하고 파일을 제거한 뒤 다시 통과시킵니다. 타입 검사 통과는 조건부 integration/E2E 테스트가 실제 실행됐다는 의미가 아니므로 실행 결과·skip 사유를 별도로 기록합니다.

보안/의존성 유지보수 작업에서는 `npm audit --audit-level=high`와 `npm audit --omit=dev --audit-level=high`를 각각 실행하고, [보안 의존성 갱신 기록](security-dependencies.md)에 잔여 항목과 적용 버전을 남깁니다. 함께 `npm test`, `npm run test:e2e`, `npx tsc --noEmit`를 묶어 확인합니다. direct dependency를 올린 뒤 transitive 취약점이 남으면, 가능한 한 patch/minor 범위에서 lockfile 재해결이나 `overrides`로 먼저 정리합니다.

### Maven 중복 POM 속성 검증

```bash
bash scripts/verify-worktree.sh src/core/shared/maven-cache.test.ts src/core/shared/maven-repositories.integration.test.ts src/core/shared/maven-project.test.ts
```

Jetty 9.4.53.v20231009에서 발견한 `testcontainers.version` 중복 선언(`1.19.0` 다음 `1.16.1`)을 실제 XML 파싱 경로에 입력합니다. 네트워크 응답·메모리 캐시·원본 XML 디스크 캐시 모두 마지막 선언값을 사용하고, 저장된 XML과 복수 의존성 배열은 보존되는지 확인합니다. 실제 resolver를 통과하는 부모/BOM fixture는 `testcontainers-bom:1.16.1`을 필수 POM 목록에 포함하고 쉼표로 합친 버전을 요청하지 않아야 합니다. 전체 프로젝트 POM 입력에서도 중복 속성으로 표현한 프로젝트 버전과 의존성 버전을 검증합니다. 이 회귀 테스트는 외부 네트워크 호출 없이 실행됩니다.

## 테스트 종류

### 실제 구현 검증과 중복 정리

테스트는 운영 코드의 진입점이나 생성된 결과물을 검증합니다. 테스트 파일 안에 버전 비교, 파일명 생성, 캐시 키 계산 등의 로직을 다시 만든 뒤 그 함수만 호출하면 운영 코드가 잘못되어도 통과하므로 제품 회귀 검증으로 취급하지 않습니다. 외부 시스템을 대체하는 mock, 입력 fixture 생성, 결과 파일을 독립적으로 읽는 검증 도구는 이와 구분합니다.

2026-09-13 정리에서 다음과 같은 오래된 검증을 제거했습니다.

| 제거한 검증 | 이유 | 유지한 검증 |
| --- | --- | --- |
| Maven·npm·pip·Conda·YUM·Docker의 로컬 파서·버전 비교·패키지 정보 검증 | 테스트 안에서 만든 규칙·문자열·상수만 확인하여 운영 downloader/resolver의 오류를 잡지 못함 | 실제 downloader 메서드, resolver, 메타데이터 파서와 패키지별 통합 테스트 |
| 언어·YUM·Docker의 영구 `it.skip` 검색·버전 조회 | 실행되지 않는 과거 네트워크 smoke가 별도로 남아 있음 | `INTEGRATION_TEST=true`로 활성화하는 패키지별 통합 테스트 |
| 공통 resolver의 영구 skip된 YUM 케이스 | OS 패키지 정보 없이 라이브러리 resolver 경로에서 YUM 전이 의존성을 해결한다는 과거 기대값 | 배포판·OS 패키지 정보를 사용하는 OS resolver와 IPC 서비스 테스트 |
| `packager.test.ts`의 로컬 유틸리티와 singleton 중복 | 실제 구현을 호출하지 않고 지원 압축 형식·분할 파일명·매니페스트를 별도로 정의 | `archive-packager.test.ts`, `file-splitter.test.ts`, `script-generator.test.ts`와 설치 스크립트 통합 테스트 |
| `src/core/cache-manager.test.ts`의 로컬 캐시 유틸리티 | 운영 artifact cache의 해시 키·매니페스트와 다른 모델을 검증 | 같은 파일의 실제 `ArtifactCacheManager` 호출 테스트와 별도 캐시 모듈 테스트 |
| 캐시 hit·파일 누락·체크섬 실패·LRU라고 이름 붙인 일부 케이스 | 잘못된 fixture 키로 cache miss만 검증하거나 한도 미만 항목 하나만 저장하여 해당 분기에 진입하지 않음 | 실제로 수행하던 cache miss·항목 저장 경로의 기존 테스트 |
| `email-sender-mock.test.ts` | mock의 고정 반환값과 방금 호출한 `vi.fn()` 기록만 확인 | mock factory의 `satisfies` 타입 검사, 실제 메일러 및 mock을 사용하는 전달 흐름 테스트 |

캐시의 오도하는 케이스를 제거한 것을 해당 checksum·LRU 분기의 검증 완료로 해석하지 않습니다. 범위가 다른 `ArtifactCacheManager`, `CacheStore`, OS 메타데이터 캐시의 테스트도 서로 대체하지 않습니다.

제거 대상에 실제 동작을 검증하는 assertion이 섞여 있으면 보존합니다. 캐시 저장 후 항목 수 확인은 기존 `addToCache` 성공 테스트로, pip 테스트에 있던 실제 `sanitizePath`의 금지문자 제거 확인은 `path-utils.test.ts`로 옮겼습니다.

동일한 기능을 다루더라도 실행 경계가 다르면 유지합니다. 실제 handler와 기본 service factory를 함께 호출하는 테스트는 의존성을 주입한 service 단위 테스트와 별개의 보호이며, 브라우저 E2E·실제 파일·loopback HTTP·네이티브 소비자 테스트 역시 단위 테스트와 구분합니다. 테스트 본문이 같은 `it.each`라도 입력 집합이 다르면 중복으로 제거하지 않습니다.

정리 검증은 `bash scripts/verify-worktree.sh --coverage`와 `npm run typecheck:tests`를 사용합니다. 삭제 전후의 테스트 목록과 운영 core의 실행된 statement·function·branch 위치를 대조하며, 커버리지 하한이나 테스트 수집 범위를 낮춰 삭제를 숨기지 않습니다. 커버리지 일치는 실행 경로의 보존을 나타내며 모든 동작의 완전한 검증을 뜻하지는 않습니다.

이번 Node 24 검증에서 기본 테스트는 3,229 passed / 159 skipped에서 2,837 passed / 146 skipped로 순 405개 줄었습니다. core 133개 파일의 실행된 statement·function·branch 위치는 동일했고, 커버리지도 82.61% / 73.35% / 86.07% / 83.62%로 유지되었습니다. 앱·Electron·테스트 TypeScript 검사와 린트도 오류 없이 통과했습니다. 외부 저장소·네이티브 도구·플랫폼 조건으로 남은 skip은 실행 성공으로 계산하지 않습니다.

### 1. 단위 테스트

- 설정 파일: `vitest.config.ts`
- 기본 include: `src/**/*.test.ts`, `src/**/*.test.tsx`, `electron/**/*.test.ts`, `tests/unit/**/*.test.ts`, `tests/unit/**/*.test.tsx`
- 기본 exclude: `node_modules`, `dist`, `tests/e2e/**`
- 기본 실행 환경: `node`

테스트 timeout과 hook timeout은 각각 30초이며 `forks` pool을 사용합니다. 테스트 파일은 주로 구현 옆의 `src/`와 `electron/`에 있으며, `tests/unit`에는 macOS 릴리스 산출물·업데이트 지원·패키징 명령 및 보안 의존성 검증이 있습니다.

렌더러 훅처럼 DOM이 필요한 일부 테스트는 파일 상단 `// @vitest-environment jsdom` 주석으로 개별 override 합니다. 다운로드 페이지 controller, `use-os-download-flow`, `use-settings-form-actions` 테스트가 이 방식을 사용합니다. Electron preload API와 외부 경계는 mock하고 실제 React 훅의 상태 전이와 정리 동작을 검증합니다. 실행에는 `package.json`에 선언된 `jsdom`과 `@testing-library/react`가 필요하며, 일부 의존성이 빠진 기존 `node_modules`를 재사용한 결과를 전체 테스트 통과로 간주하지 않습니다.

대상 예시:

- downloader / resolver 로직
- packager / cache / config / shared 유틸리티
- Electron `services/` 오케스트레이션과 package router/helper
- 네트워크 호출을 모킹한 내부 동작
- renderer form 계약 유틸리티 (`src/renderer/pages/settings/settings-form-utils.test.ts`)
- renderer store / hook 오케스트레이션 (`cart-store`, `download-store`, `settings-store`, `use-download-page-controller`)

Phase 1 characterization 범위에서 특히 회귀 게이트로 삼는 테스트는 다음과 같습니다.

- `src/core/resolver/pip-resolver.characterization.test.ts`
  - simple / extras / conflicts / markers / wheel-tags 5개 fixture를 JSON snapshot으로 고정
- `electron/services/download-orchestrator.test.ts`
  - 패키지 매니저별 happy path 매핑, 취소 경계, concurrency limiter, 진행률 이벤트 순서를 고정
- `src/renderer/stores/cart-store.test.ts`
- `src/renderer/stores/download-store.test.ts`
- `src/renderer/stores/settings-store.test.ts`
- `src/renderer/pages/download-page/hooks/use-download-page-controller.test.tsx`

### 기능·오류·경계값 회귀 범위

기존 동작의 오류·경계값을 다음 테스트에서 검증합니다. 아래 테스트는 실제 레지스트리나 SMTP 서버에 접속하지 않습니다.

| 영역               | 테스트 위치                                                                                                                             | 주요 검증                                                                                                        |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| CLI 설정·캐시      | `src/cli/commands/{config,cache}.test.ts`                                                                                               | 값 변환, 조회·초기화, 빈 캐시, 삭제 확인 거부, 디렉토리 소실, EACCES/EPERM, 실패 후 삭제 방지                    |
| Electron 저장·조회 | `electron/{config,cache,history,version}-handlers.test.ts`                                                                              | JSON 오류, 파일 권한·용량 오류, 히스토리 상한·순서, 빈 결과, 버전 캐시와 재시도                                  |
| Electron 다운로드  | `electron/services/{dependency-resolve-service,download-progress,os-search-service,os-package-router,os-download-orchestrator}.test.ts` | 미지원 입력, 의존성·검색 실패, 진행률 제한, 취소, 패키징 실패와 임시 파일 정리                                   |
| Docker             | `src/core/downloaders/docker-{auth,blob-downloader,catalog-cache,manifest-service,search-service}.test.ts`, `docker-download.test.ts` | 인증 거부·토큰 만료, 빈 목록, 플랫폼별 manifest 선택, 체크섬 불일치, 파일 권한, 캐시 복구, stream writer lifecycle과 control 옵션 전달 |
| OS 패키지          | `src/core/downloaders/os-shared/{archive-packager,dependency-tree}.test.ts`, `src/core/resolver/os-resolver-utils.test.ts`              | 압축 형식·스크립트, 누락 파일, 순환·중복 의존성, 버전·아키텍처 필터, 요청 간 상태 격리                           |
| Python             | `src/core/shared/{pip-candidate,pip-tags,pip-provider,pypi-utils}.test.ts`                                                              | ABI·플랫폼, Python/패키지 버전 제약, 철회·시험 배포, 후보 없음, 의존성·캐시·실패 후 재시도                       |
| Conda·Maven        | `src/core/shared/{conda-utils,conda-validator,maven-utils}.test.ts`                                                                     | 압축 인덱스/일반 인덱스/API fallback, noarch, Python 빌드, 채널 거부, classifier, 잘못된·빈 응답                 |
| HTTP·파일·캐시     | `src/core/shared/{axios-http-client,file-utils}.test.ts`, `src/core/shared/file-utils-http.integration.test.ts`, `src/core/shared/cache/cache-store.test.ts` | 상태·오류·진행률 전달, non-2xx 응답과 partial 정리, redirect, pause/cancel 정리, TTL 경계, 동시 실패·재시도, 손상 JSON·권한 오류 |
| 메일               | `src/core/mailer/email-sender-errors.test.ts`                                                                                           | 첨부 제한과 같은 크기/초과, 인증·수신자·파일 접근 오류, 부분 발송 중단, 연결 재시도                              |
| 렌더러 훅          | `src/renderer/pages/settings/use-settings-form-actions.test.ts`, `src/renderer/pages/download-page/hooks/use-os-download-flow.test.ts`  | 입력 검증·미저장 이동 방지, SMTP·캐시 실패, OS 선택, 늦은 응답, 히스토리·장바구니 보존, 구독 해제                |

커버리지는 `npm run test:coverage` 또는 `bash scripts/verify-worktree.sh --coverage`로 확인합니다. 집계 대상은 `src/core/**/*.ts`이며 테스트 파일과 index barrel은 제외합니다. CLI, Electron, 렌더러를 포함한 전체 앱 수치가 아닙니다. text 보고서는 콘솔에, JSON/HTML 및 `lcov.info`는 `coverage/`에 생성됩니다. 외부 레지스트리 실제 연동 및 OS별 파일시스템 동작 전체를 mock 테스트가 보장하지는 않습니다.

| core 지표 | 2026-09-13 CI 기준선 | 실패 하한 |
|-----------|--------------------|-----------|
| statements | 82.29% | 80% |
| branches | 72.86% | 70% |
| functions | 85.96% | 83% |
| lines | 83.25% | 81% |

기준선은 [CI run 34743483729](https://github.com/jonggeun2001/DepsSmuggler/actions/runs/34743483729/job/103687031800)의 `All files` 행입니다. include가 core로 제한돼 있으므로 이 행이 전체 core 집계이며, 바로 아래 `core` 행은 직속 파일 소계입니다. 플랫폼별 실행 차이를 고려해 약 2–3%p의 여유를 둔 하한을 적용합니다. 값 아래로 떨어지면 Vitest가 실패합니다. 실패를 없애기 위해 하한을 낮추지 말고 누락된 회귀 테스트나 변경된 측정 범위를 먼저 확인합니다. 부분 테스트에 coverage를 적용하면 전체 core 기준을 만족하지 못할 수 있으므로 CI 기준선은 전체 suite로 측정합니다. [Vitest coverage 설정](https://vitest.dev/config/coverage)

### Electron 기본 TLS 검증

`bash scripts/verify-worktree.sh electron/main-lifecycle.test.ts src/core/shared/axios-http-client.test.ts`로 앱 시작 경계와 HTTP 어댑터를 검증합니다. 시작 테스트는 Electron 창·핸들러만 대체하고 실제 `main.ts`의 TLS 분기와 loopback HTTPS 서버, axios/Node HTTPS를 실행합니다. 기본값·`true`·잘못된 환경변수 값의 자체 서명 인증서 거부, 신뢰 CA를 명시한 연결 성공, 호스트 이름 불일치 거부, 명시적인 `DEPSSMUGGLER_STRICT_SSL=false` 완화 동작을 구분합니다.

테스트 전용 인증서/키는 `electron/test-fixtures/`에 있고 외부 서버나 개인 인증서는 사용하지 않습니다. 테스트 후 환경변수·axios 기본 agent를 복구하고 연결·서버를 정리합니다. 기존 lifecycle 테스트가 `STRICT_SSL=true`만 지정해 기본값 오류를 놓쳤으므로 미지정 실행을 별도 회귀 사례로 유지합니다. 이 검증은 실제 TLS 연결을 포함하지만 새 packaged 앱의 전체 GUI 실행이나 모든 저장소의 인증서 체인을 검증한 것은 아닙니다.

### HTTP 다운로드 응답 오류 검증

`src/core/shared/file-utils-http.integration.test.ts`는 loopback HTTP 서버의 실제 404·503 응답을 `downloadFile`에 전달합니다. `downloadFile`은 응답을 파일에 연결하기 전에 2xx 여부를 확인하고, 실패 시 상태 코드와 응답 진단을 포함해 reject하며 progress 완료 콜백을 호출하지 않고 destination의 partial 파일을 삭제해야 합니다. 정상 200과 301/302 redirect는 기존 바이트·진행률 동작을 유지하고, 상대 `Location`과 20회 redirect 한도도 검사합니다. 실패한 요청을 downloader 내부에서 자동 성공이나 자동 재시도로 바꾸지 않으며, 명시적인 사용자 재시도만 새 HTTP 요청을 시작합니다.

`use-download-page-controller.test.tsx`의 HTTP 회귀는 실제 orchestrator·router·`downloadFile`·파일 시스템·delivery pipeline을 렌더러 controller에 연결합니다. Conda 항목의 404와 503 요청은 실패 항목·실패 이력만 남기고 파일과 ZIP을 만들지 않아야 합니다. 같은 항목을 같은 경로로 재시도해 200 응답을 받으면 성공 이력과 ZIP을 만들고, ZIP 내부 파일도 전송한 바이트와 일치해야 합니다. 창의 이벤트 전달과 이력 저장 IPC만 테스트 경계로 대체하며 HTTP·파일 저장·압축은 실제로 실행합니다. 입력은 전송 검사용 바이트이므로 이 테스트는 Conda 설치를 검증하지 않습니다.

### 설정·히스토리 저장 동시성과 프로세스 중단

`src/core/shared/atomic-json-store.test.ts`는 실제 임시 디렉터리에서 원자적 교체, 직렬화/rename 실패 시 원본 보존, 임시 파일 정리, 경로별 큐의 순서와 오류 후 재개를 검증합니다. `tests/fixtures/atomic-json-store-child.cjs`는 실제 TypeScript 저장 모듈을 변환해 별도 프로세스에서 실행합니다. rename 경계를 IPC로 통제해 강제 종료하고 새 읽기 프로세스로 기존/새 JSON을 확인합니다. 전원 손실 내구성이나 서로 다른 프로세스의 동시 변경 병합을 검증하는 테스트는 아닙니다.

`electron/history-handlers.test.ts`는 통제된 read/write 지연으로 동시 추가와 혼합 변경의 순서, 실패 후 후속 요청, 최신순/100개 상한, 잘못된 입력·파일 보존 계약을 검사합니다. `electron/config-handlers.test.ts`와 `settings-validation.test.ts`는 GUI/레거시 설정과 미래 데이터 보존, 잘못된 필드 거부, 조회 시 메모리 보정에 넘기는 계약을 검사합니다. `src/core/config-persistence.test.ts`는 같은 파일을 쓰는 두 ConfigManager의 부분 변경을 직렬화하고, 손상 JSON에 대한 업데이트가 원본을 덮어쓰지 않는지 실제 파일로 확인합니다. `electron/history-realfile.test.ts`와 `electron/config-handlers.integration.test.ts`는 실제 파일과 공용 큐/저장 함수를 사용해 IPC 왕복·순서·오류 시 원본 보존을 확인합니다. 기존 `config.test.ts`의 암호화 마이그레이션과 CLI 캐시 설정 integration도 유지합니다.

```bash
bash scripts/verify-worktree.sh src/core/shared/atomic-json-store.test.ts src/core/shared/settings-validation.test.ts src/core/config.test.ts src/core/config-persistence.test.ts electron/history-handlers.test.ts electron/history-realfile.test.ts electron/config-handlers.test.ts electron/config-handlers.integration.test.ts
```

### OS 파일 스트리밍 회귀

`src/core/downloaders/os-shared/base-downloader-stream.integration.test.ts`는 실제 Web stream과 파일 writer로 backpressure·writer 종료 후 검증·취소·응답/디스크 오류·재시도·검증 실패 정리와 삭제 실패 시 원인·취소 결과 보존을 확인합니다. CLI backend 테스트는 실제 staging 디렉터리의 실패 후 삭제를, GUI orchestrator 테스트는 downloader 경계에서 취소·skip·패키징·정리 계약을 검사합니다. 파일 크기별 메모리와 이벤트 루프 비교는 [OS 스트리밍 성능](os-streaming-performance.md)의 `scripts/profile-os-streaming.mjs`를 사용하며 앱 빌드/외부 네트워크는 필요하지 않습니다.

### HTTP 스트림 중단과 부분 파일 검증

`src/core/shared/file-utils-interrupted.integration.test.ts`는 loopback HTTP 서버가 Content-Length를 선언한 200 응답의 첫 번째 chunk만 보낸 뒤 연결을 끊는 상황을 실제 `downloadFile`에 두 번 전달합니다. 응답의 `error`·`aborted`·정상 완료 전 `close`와 Content-Length 불일치는 성공으로 끝나지 않아야 하며, 이미 전달된 진행률은 남겨도 완료 진행률은 보고하지 않고 destination 부분 파일을 닫아 삭제해야 합니다. Content-Length가 없는 chunked 응답이 정상적으로 끝나는 경우와 헤더 오류, pause/resume, 명시적인 AbortSignal 취소도 같은 파일 경계에서 구분합니다.

`use-download-page-controller.test.tsx`의 전송 회귀는 실제 orchestrator·router·파일 시스템·delivery pipeline에서 200 응답이 중간에 끊긴 항목을 실패 이력으로 남기고 ZIP을 만들지 않는지 확인합니다. 사용자가 같은 항목을 명시적으로 재시도해 완전한 200 응답을 받으면 새 바이트만으로 성공 이력과 ZIP을 만들고, ZIP 내용이 응답 바이트와 일치해야 합니다. 자동 재시도나 수동 취소를 스트림 중단 성공으로 취급하지 않으며, retry/cancel 상태와 HTTP 실패 상태를 구분합니다.

### CLI 캐시 설정 검증

`src/cli/cache-commands.integration.test.ts`는 실제 파일·디렉터리가 섞인 캐시에서 별도 CLI 프로세스로 `cache list`를 실행합니다. 정상 디렉터리의 패키지 정보와 개수가 표시되고 일반 파일은 목록에서 제외되는지 확인합니다. `commands/cache.test.ts`는 심볼릭 링크 제외, 디렉터리가 없는 경우, manifest 유무에 따른 표시를 검증합니다.

같은 통합 테스트에서 캐시 경로가 일반 파일일 때 `cache size/list/clear --force`가 실제 종료 코드 `1`과 파일 작업 오류를 반환하고 파일을 보존하는지 검사합니다. 없는 디렉터리는 세 명령 모두 종료 코드 `0`을 유지해야 합니다. POSIX의 일반 사용자 환경에서는 임시 디렉터리의 권한을 차단해 실제 권한 오류도 확인하고 테스트 후 권한을 복구합니다. 이 권한 검사는 Windows와 root 실행 환경에서 제외하며, `EACCES`·`EPERM` 처리와 삭제 실패는 단위 테스트에서도 검증합니다.

`src/cli/cache-settings.integration.test.ts`는 격리한 사용자 디렉터리와 별도 CLI 프로세스로 설정 저장·조회가 연결되는지 확인합니다. 로컬 HTTP APK 저장소를 이용해 캐시 비활성화 시 재요청과 파일 미생성, 활성화 시 저장·재사용, 설정한 크기 한도에 따른 캐시 저장 생략도 검사합니다. 잘못된 입력의 종료 코드와 설정 파일 보존은 실제 CLI 경계에서 확인합니다.

`src/core/config.test.ts`는 저장 키와 이전 별칭의 우선순위, 비동기 API와의 호환성, 불리언·양의 안전 정수 검증을 담당합니다. OS backend 테스트는 옵션 전달을 확인하고, `cache-manager.test.ts`는 실제 임시 디렉터리에서 LRU와 한도 초과 항목의 저장 생략을 검증합니다. 저장 순서와 조회 순서를 다르게 만든 뒤 작은 용량으로 다시 열어도 최근 조회한 항목이 남는지 확인합니다. 이 테스트에는 native apt/yum/apk 실행 파일이 필요하지 않습니다.

### Conda defaults 채널 검증

- `conda-channel.test.ts`, `conda-cache.test.ts`, `conda-utils.test.ts`: 기본 `defaults`의 공식 URL, 명시적 `main`과 사용자 지정 origin 유지, repodata 요청 및 API 파일 URL 구성을 검증합니다.
- `conda.test.ts`, `conda-resolver-target.test.ts`: downloader/resolver의 메타데이터·후보 조회 경계를 모킹해 대상 subdir와 `noarch`의 다운로드 URL을 검증합니다. downloader의 API 응답 모킹으로 `main` 소유자 매핑과 논리 채널 유지, 중복 subdir 방지도 확인합니다.
- `conda-validator.test.ts`, `download-package-router.test.ts`: 채널 HEAD 검증과 Electron의 파일명 기반 URL 생성에도 같은 규칙이 적용되는지 확인합니다.

실제 네트워크 smoke는 격리한 사용자 디렉터리에서 `download -t conda -p six -V latest --no-deps --conda-channel defaults`를 실행하고 종료 코드, 요청 URL, 아카이브와 manifest를 검사합니다. `--target-os linux --arch x86_64` 및 일반 `conda-forge` 채널도 대조합니다. 이 검증은 패키지 다운로드 범위이며 생성된 스크립트로 Conda 환경을 설치하는 검증은 별도입니다.

### Maven 모델 POM 검증

`src/core/resolver/maven-resolver.test.ts`는 `latest` 메타데이터의 실제 버전으로 루트 POM과 파일명을 만드는지, release fallback·빈 버전 실패·classifier/type 보존·명시 버전의 조회 생략을 검증합니다. `src/cli/commands/download.test.ts`는 기본 Maven `--no-deps`에서 `latest`만 깊이 0의 루트 해결을 거쳐 다운로드 큐로 전달되는지 확인합니다. 실제 저장소 검증에서는 같은 좌표의 의존성 포함/제외 CLI를 실행하고 메타데이터 버전과 아카이브·manifest를 비교합니다.

Parent POM과 import BOM이 조회 캐시에만 남아 오프라인 출력에서 누락되는 문제는 다음 기본 회귀 세트로 검증합니다. `INTEGRATION_TEST` 설정 없이 실행하며 외부 Maven Central에 접속하지 않습니다.

| 테스트 | 검증 범위 |
|--------|-----------|
| `src/core/shared/maven-effective-dependencies.test.ts` | 부모 일반 의존성 상속, 자식 필드·제외 목록 병합, 3단계 속성 해석, 직계 부모 좌표의 project.parent/pom.parent/parent 별칭과 BOM 부모 문맥 격리, 공유 부모의 자식 문맥 격리, import BOM 일반 의존성 미확장 |
| `src/core/shared/maven-bom-processor.test.ts` | 전체 GAV로 모델 POM 중복 제거, 깊은 부모/BOM 체인, Parent/BOM/혼합 순환, 공유 BOM 그래프의 반복 처리 제한, 자식 문맥의 부모 관리 속성 해석, 직접 관리와 같은 BOM GA의 다른 버전 child import 우선순위, parent direct management 우선, imported BOM 독립 속성, 필수 모델 누락·미해결 좌표, 호출 간 상태 초기화 |
| `src/core/resolver/maven-model-resolution.test.ts` | Deequ → Janino의 project.parent.version 치환과 부모 POM 포함, 전이 패키지의 BOM 버전 적용과 모델 POM 포함, Parent 일반 dependencies 상속, 형제 간 관리 버전 격리와 루트 관리 우선순위, 같은 부모의 여러 버전, 깊이 경계의 부모 수집, POM 조회 실패, 깊은 그래프 평탄화 및 순환·공유 노드 종료, 공유 노드 간 교차 순환 간선 차단과 자손 보존, 같은 GAV의 JAR/POM 구분, 충돌로 제외된 모든 실제 버전의 아티팩트·하위 descriptor closure 보존 |
| `src/core/shared/maven-parent-pom-download.test.ts` | Flink 전이 체인 fixture의 부모/BOM POM 및 compile/runtime JAR·부속 POM·SHA1 실제 파일, 미사용 관리 항목 631개와 optional/test 제외, JAR/POM 동시 보존, 필수 부모 404 및 모델 조회 후 POM 파일 저장 실패 |

다운로드 회귀는 Axios adapter의 HTTP 응답만 XML/JAR/SHA1 fixture로 대체합니다. `resolveAllDependencies()`부터 실제 resolver·POM 파싱·캐시·`MavenDownloader`와 임시 디렉터리 파일 쓰기를 실행합니다. Electron 라우터의 같은 GAV 직렬화와 최상위 복사본은 기존 `electron/services/download-package-router.test.ts`에서 별도로 검증합니다.

```bash
bash scripts/verify-worktree.sh \
  src/core/shared/maven-bom-processor.test.ts \
  src/core/resolver/maven-model-resolution.test.ts \
  src/core/shared/maven-parent-pom-download.test.ts \
  electron/services/download-package-router.test.ts
```

이 fixture 검증은 실제 Maven Central의 현재 파일 존재 여부나 외부 Maven 실행의 오프라인 성공을 보장하지 않습니다. 외부 저장소 검증에는 아래 통합 테스트를 별도로 사용하고, 실행 명령·대상 좌표·파일 확인 결과를 해당 작업의 검증 기록에 남깁니다.

### Maven 다운로드 취소·일시정지 검증

`src/core/downloaders/maven-download-controls.integration.test.ts`는 7개 parameterized 사례에서 실제 `DownloadOrchestrator`·session 상태·Electron download router·`MavenDownloader`·Axios stream·파일 시스템·ZIP 패키징을 함께 실행합니다. Maven 저장소만 loopback HTTP fixture로 대체하고, 창의 `webContents.send` 이벤트 수집기와 task scheduler만 테스트 경계로 대체합니다. 큰 JAR가 일부 기록된 뒤 공개 `cancelDownload()`로 취소되면 `AbortSignal`이 요청·응답·writer를 중단하고 부분 파일과 후속 POM/ZIP 산출물을 남기지 않는지 확인합니다. 같은 orchestrator에서 새 session으로 명시적으로 재시도해 완전한 JAR/POM과 checksum-valid ZIP이 생성되고 두 session의 완료 이벤트가 섞이지 않는지도 검사합니다. 일시정지 중에는 wire나 stream buffer에 일부 데이터가 남을 수 있으므로, 전송량 전체가 아니라 pause gate 뒤의 디스크 파일 크기와 progress 이벤트가 안정되는지 검사하고, 공개 `resumeDownload()` 후 같은 파일이 정상 완료되는지 확인합니다. JAR와 POM 본문 일시정지, 일시정지 중 취소, 취소 후 다음 아티팩트 요청 차단을 각각 포함합니다.

이 회귀는 POM packaging 조회와 SHA1 조회·쓰기처럼 본문보다 짧은 단계가 취소 뒤 다음 파일을 시작하지 않는지도 확인합니다. 실행은 실제 Axios 스트림과 파일 시스템을 사용하며, 즉시 완료되는 mock downloader로 제어 전달을 판정하지 않습니다. Electron 창 자체는 실행하지 않고 `webContents.send`만 수집하므로, 이 테스트는 packaged GUI 빌드나 수동 GUI 실행 완료를 의미하지 않습니다. 실제 GUI 버튼·IPC 연결은 별도 opt-in harness에서 구분해 검증합니다.

```bash
bash scripts/verify-worktree.sh \
  src/core/downloaders/maven-download-controls.integration.test.ts
```

### Maven 모든 버전 반출의 오프라인 소비자 검증

충돌로 선택하지 않은 버전의 원래 아티팩트 또는 POM·하위 closure가 캐시에만 있고 반출 목록에는 없는 경우를 별도로 검증합니다. 실제 Flink 1.20.5 CLI 실행에서는 `flink-core`가 요구하는 Kryo 2.24.0 JAR와 `chill-java:0.7.6`이 참조하는 Kryo 2.21 경로의 실제 아티팩트·POM·부모/하위 descriptor가 발견된 형태로 압축물·manifest 및 생성 설치 스크립트의 대상 저장소에 반영되는지 확인합니다. 단순 종료 코드나 캐시 파일 존재만으로 성공을 판정하지 않습니다.

`src/core/packager/maven-native-consumer.integration.test.ts`는 기본 테스트에서도 로컬 HTTP fixture로 resolver·다운로더·압축물을 검증하고, macOS/Linux에서는 생성한 Bash 설치 스크립트를 실행해 원본 아티팩트·POM·체크섬 전달을 확인합니다. Windows 기본 검사에서는 압축물 검증까지 수행합니다. 같은 파일의 native 검사는 `DEPS_SMUGGLER_NATIVE_MAVEN=1`일 때 실행합니다. Linux와 기존 `mvn`이 필요하며, opt-in 상태에서 도구가 없으면 실패합니다. 테스트는 별도의 의존성 없는 프로젝트로 Maven 빌드 플러그인만 격리된 저장소에 준비한 후, 실제 resolver·downloader·압축기·생성 Bash 스크립트로 전달한 fixture를 `mvn -o package`로 소비합니다. fixture POM을 bootstrap 단계에서 미리 받아 누락을 가리지 않고, 의존성 선언 순서가 다른 두 소비자가 각각 Kryo에 대응하는 충돌 버전을 선택해도 오프라인 빌드가 성공하는지 검사합니다. 2.21 JAR만 제거한 대조군에서는 정확한 누락 좌표와 실패 종료를 요구합니다. 실제 사용자 `~/.m2`나 호스트 패키지 설치는 사용하지 않습니다.

```bash
DEPS_SMUGGLER_NATIVE_MAVEN=1 bash scripts/verify-worktree.sh \
  src/core/packager/maven-native-consumer.integration.test.ts
```

이 검사는 fixture의 오프라인 의존성 해석과 패키징을 확인합니다. 임의 사용자 프로젝트의 플러그인·확장·모든 Maven 프로파일을 포함한 오프라인 빌드까지 보장하지는 않습니다.

### 빈 `--file` 입력 검증

`src/cli/empty-package-file.integration.test.ts`는 빈 파일·공백만 있는 파일·주석만 있는 파일을 별도 Node.js 프로세스에서 실행합니다. 테스트 전용 user directory와 경로에 공백이 있는 출력 디렉터리를 사용하며, 입력 오류가 종료 코드 `1`을 반환하고 archive와 설치 스크립트를 만들지 않는지 확인합니다. 단위 테스트는 parser 결과가 비어 있을 때 resolver, 출력 디렉터리, 다운로드 큐, archive, script generator가 호출되지 않는 순서를 검증합니다.

### YUM 메타데이터와 검색 오류 검증

`src/core/downloaders/os-metadata-parsers.test.ts`는 실제 gzip XML 파서에 1,001개의 표준 엔티티를 전달해 정상 디코딩을 확인하고, 100,000회 한도 초과 및 취소 오류 전달을 검증합니다. `src/core/resolver/os-resolvers.test.ts`는 primary 누락, 비활성 저장소 제외, 뒤쪽 저장소 실패 후 일부 목록이 남지 않는지와 동일 resolver 재시도를 확인합니다.

같은 파서 테스트는 버전 `1.0`, release `01`, 의존성 버전 `1.0`의 값과 런타임 문자열 타입을 확인합니다. 숫자 모양이 아닌 버전과 숫자형 epoch·파일 크기·설치 크기도 함께 검사합니다. Resolver 테스트는 이전 숫자형 배열 캐시와 스키마 1·2, 잘못된 스키마·파일 정보를 다시 파싱하고, 스키마 3 결과를 JSON으로 저장·복원한 새 resolver가 문자열·필수 선행 의존성·primary 파일 정보를 유지하며 캐시를 재사용하는지 확인합니다.

`src/core/downloaders/yum-prerequisites.integration.test.ts`는 loopback 서버의 원본 YUM XML을 parser와 기본 resolver로 읽어 `pre=1` 요구 항목을 필수 의존성으로 포함하는지 확인합니다. 별도 recommends와 순환 관계를 포함한 fixture로 누락이나 무한 탐색을 검사하며, 이 검사는 native RPM 설치를 대신하지 않습니다.

`src/core/downloaders/yum-file-provides.integration.test.ts`는 loopback primary XML의 파일 제공 정보를 실제 parser → JSON 저장·복원 → 저장소 생성 경로로 검증합니다. `/usr/bin/sh`, 단일·복수 파일, dir·ghost 타입, XML 특수문자, 중복과 파일 없는 패키지를 검사하며 생성 primary·filelists의 패키지별 연결을 확인합니다. fixture RPM은 가짜 payload이므로 실제 설치는 별도 native DNF 검증이 필요합니다.

`src/cli/yum-metadata-failure.integration.test.ts`는 로컬 HTTP 서버의 repomd/primary XML을 실제 자식 CLI로 읽습니다. XML 제한 초과 시 저장소·원인과 종료 코드 `1`이 전달되고 빈 검색 성공으로 바뀌지 않아야 합니다. 이 세 파일은 외부 저장소 없이 기본 테스트에서 실행합니다.

`src/core/downloaders/os-shared/repo-packager.test.ts`의 YUM 회귀는 생성된 `primary.xml.gz`를 풀어 self-provide와 `OSPackageInfo.provides`의 distinct capability 이름이 함께 기록되는지, XML 특수 문자가 escape되는지 확인합니다. 이 단위 검사는 native RPM 도구나 외부 저장소를 사용하지 않습니다. 별도 Rocky Linux/DNF 검증에서는 새 임시 저장소의 `primary.xml.gz`에 실제 RPM이 제공하는 capability 이름이 들어갔는지 먼저 비교하고, 그 다음 격리 installroot에서 로컬 저장소를 소비합니다. native DNF 결과는 해당 실행의 종료 코드와 로그로 판단하며, 이 문서의 단위 회귀만으로 전체 Rocky 시스템 설치 성공을 의미하지 않습니다.

`src/core/downloaders/os-shared/yum-payload-validation.test.ts`는 실제 임시 fake RPM을 사용해 매핑 누락, 디렉터리·심볼릭 링크 소스와 목적지, `Packages/` 충돌, 대소문자만 다른 basename 충돌을 복사 전에 거부하는지 확인합니다. stale model 크기·체크섬을 사용하지 않고 실제 payload basename·byte size·SHA-256을 `primary`, `filelists`, `other`에 일관되게 기록하는지, 공백·`#`·`&`가 있는 파일명을 URI와 XML 규칙으로 처리하는지도 검사합니다. `yum-file-provides.integration.test.ts`의 loopback metadata 소비와 fake RPM은 파서·패키저 경계만 검증하며 native DNF 설치나 전체 출력 rollback을 의미하지 않습니다.

`yum-delivered-payload.integration.test.ts`는 생성된 repomd → primary → 파일을 로컬 HTTP 서버에서 실제 YUM 파서·다운로더로 읽습니다. 원래 파일명이 `literal space#&%20.rpm`일 때 요청 경로가 `literal%20space%23%26%2520.rpm`이 되고, 받은 바이트와 체크섬이 복사본과 일치해야 합니다. 여러 버전·release·아키텍처의 보존과 `installedSize: 0`도 단위 회귀에서 검사합니다. 심볼릭 링크 파일 테스트는 Windows에서 명시적으로 건너뛰며 일반 파일·디렉터리 검증은 모든 플랫폼에서 실행합니다.

```bash
bash scripts/verify-worktree.sh src/core/downloaders/os-shared/yum-payload-validation.test.ts src/core/downloaders/yum-delivered-payload.integration.test.ts src/core/downloaders/yum-file-provides.integration.test.ts src/core/downloaders/yum-provides-repository.integration.test.ts src/core/downloaders/os-shared/repo-packager.test.ts
```

`src/core/downloaders/yum-provides-repository.integration.test.ts`는 loopback HTTP 서버의 압축 `primary.xml.gz`를 실제 YUM parser로 읽은 뒤, parser 결과를 `OSRepoPackager.createLocalRepo`에 전달해 생성 metadata의 capability와 XML escape를 확인합니다. RPM payload는 작은 fake 파일이며, local HTTP parser→packager 경계만 검증하므로 native RPM/DNF 설치 성공을 의미하지 않습니다.

`src/core/downloaders/yum.integration.test.ts`는 현재 OS backend API로 실제 Rocky Linux 9 저장소의 `zlib` 검색(limit 3)과 의존성 없는 RPM ZIP 다운로드를 검증합니다. 오래된 다운로더 API와 조용한 조기 성공 처리를 제거했으며, 아래 명령으로 명시적으로 실행합니다. 외부 네트워크를 사용하고 임시 캐시·출력을 정리합니다. 네이티브 Yum/RPM 설치 트랜잭션을 수행하는 테스트는 아닙니다.

```bash
INTEGRATION_TEST=true bash scripts/verify-worktree.sh src/core/downloaders/yum.integration.test.ts
```

### OS 충돌 버전의 전이 의존성 검증

`src/core/downloaders/os-shared/base-resolver.test.ts`는 다운로드에 포함되는 충돌 버전의 하위 의존성과 추가 충돌을 탐색하는지 검증합니다. 순환 참조·중복 엣지에서도 패키지를 한 번만 처리하며, 고유 패키지 10,000개로 완료하는 경우와 한도를 넘겨 오류를 반환하는 경우를 구분합니다.

`src/core/resolver/apt-alternative-closure.test.ts`는 로컬 HTTP 서버의 실제 `Packages.gz`를 APT 파서와 resolver로 읽습니다. 최선 후보 외 버전이 요구하는 정확한 하위 버전과 그 하위 의존성, 순환 참조, 미해결 항목을 검사합니다. 외부 저장소 검증은 Ubuntu의 `zlib1g` 묶음에서 각 DEB 내부 control의 요구 버전을 다운로드 목록과 비교하며, 생성한 저장소 `Packages`를 원본 요구 조건의 대용으로 사용하지 않습니다. 파일·제어 정보 검사는 네이티브 APT 설치 트랜잭션과 구분합니다.

`src/core/resolver/yum-alternative-closure.test.ts`는 실제 YUM 메타데이터 fixture를 읽어 이름·버전·아키텍처가 같고 release만 다른 후보의 하위 의존성이 모두 남는지 확인합니다. 공통 resolver와 `dependency-tree.test.ts`에서도 릴리스별 탐색·노드·충돌 병합을 검사합니다.

`src/core/downloaders/apt.integration.test.ts`는 현재 OS backend API로 Ubuntu 22.04 검색, 의존성 없는 단일 DEB 다운로드, 의존성을 포함한 아카이브·저장소 출력을 검사합니다. DEB 내부의 정확한 버전 요구와 전달된 파일을 비교하며, 저장소 버전은 테스트에 고정하지 않습니다. 외부 네트워크와 DEB control 압축을 읽을 수 있는 POSIX `ar`·`tar`가 필요하며, 명시 실행 시 필수 도구가 없으면 실패합니다. 임시 캐시·출력은 정리합니다.

```bash
INTEGRATION_TEST=true bash scripts/verify-worktree.sh src/core/downloaders/apt.integration.test.ts
```

### APT 저장소 Control 필드 검증

`src/core/downloaders/apt-repo-metadata.test.ts`는 로컬 HTTP의 `Packages.gz`를 실제 파서로 읽고 저장소를 생성해 `Packages`와 `Packages.gz`의 필드를 비교합니다. 정확한 의존성 연산자와 대안, `Pre-Depends`, 제공·충돌·대체 조건, `Multi-Arch`, 설치 크기, 여러 줄 설명을 검사합니다. 로컬 파일명·크기·SHA256은 실제 파일과 비교하며 상위 저장소의 오래된 경로·체크섬이 남지 않아야 합니다. 공통 parser·resolver 테스트는 이전 캐시의 재파싱과 현재 스키마의 JSON 왕복·재사용도 검사합니다.

Linux 전용 `src/core/downloaders/apt-native-consumer.integration.test.ts`는 임시 DEB와 생성한 저장소를 네이티브 `apt-get update`·`apt-cache show`로 읽습니다. `APT_CONFIG`, 설정 파일, sources, state/status, cache, logs를 임시 경로로 격리하고 이 저장소만 조회합니다. 기본 테스트에서는 건너뛰며, `DEPS_SMUGGLER_NATIVE_APT=1`로 명시 실행하면 Linux 및 `apt-get`·`apt-cache`·`dpkg-deb`가 필요합니다. 필수 환경이 없으면 실패합니다. Ubuntu CI에서 이 검사를 별도로 실행하며, 패키지 설치 트랜잭션은 수행하지 않습니다.

```bash
bash scripts/verify-worktree.sh src/core/downloaders/apt-repo-metadata.test.ts
DEPS_SMUGGLER_NATIVE_APT=1 bash scripts/verify-worktree.sh src/core/downloaders/apt-native-consumer.integration.test.ts
```

Control continuation과 필드 의미는 [Debian Policy](https://www.debian.org/doc/debian-policy/ch-controlfields.html)를 기준으로 검사하며, 들여쓰기 문자 자체의 바이트 일치와 필드 값 보존을 구분합니다. 원본 Control 필드가 없는 API 입력도 [Debian 관계 연산자](https://www.debian.org/doc/debian-policy/ch-relationships.html)에 맞게 `<`·`>`를 `<<`·`>>`로 출력하고 `<=`·`>=`·`=`의 의미를 유지하는지 검사합니다.

실제 Ubuntu CLI 검증에서는 의존성·제공·충돌·설치 크기와 파일 정보를 DEB control 및 실물과 비교합니다. `Description`은 수신한 `Packages`와도 비교합니다. 상위 저장소가 긴 설명을 Translation 파일로 분리한 경우 DEB 내부의 긴 설명과 index의 요약은 다를 수 있으므로, 이 차이를 패키저의 필드 손실로 판정하지 않습니다. 이 저장소 구성은 [apt-ftparchive의 LongDescription 옵션](https://manpages.debian.org/bookworm/apt-utils/apt-ftparchive.1.en.html)에 설명돼 있습니다.

### APK capability 의존성 검증

`src/core/downloaders/os-metadata-parsers.test.ts`는 APKINDEX의 `so:`, `cmd:`, `pc:` 의존성과 provides를 보존하는지 확인합니다. `src/core/resolver/os-resolvers.test.ts`는 제공 APK의 패키지 버전과 capability 버전을 다르게 둔 fixture로 버전 조건·아키텍처·전이 목록·미해결 경고를 검증합니다. 일반 패키지 조건과 `--no-deps`의 루트 전용 다운로드도 기존 backend 회귀에서 확인합니다.

대체 제공자 선택은 `so:`, `cmd:`, `pc:`, `/bin/sh` fixture로 검증하며, 같은 제공 패키지의 여러 버전은 기존 충돌로 남는지도 확인합니다. 기본 테스트에 포함되는 `src/cli/apk-cached-capability.integration.test.ts`는 격리된 실제 캐시 파일에 이전 형식의 결과를 저장하고, 별도 CLI 프로세스가 로컬 HTTP 서버의 APKINDEX를 다시 파싱하는지 검사합니다. 이어지는 다운로드 프로세스는 새 캐시를 재사용하면서 루트와 제공 APK를 모두 아카이브에 넣어야 합니다. 이 로컬 회귀의 APK 응답은 다운로드 경로 검사용 fixture이며, 실제 APK 내용은 아래 네트워크 테스트로 확인합니다.

이 CLI 캐시 회귀는 실제 loopback 포트가 포함된 저장소 URL로 캐시 키를 만들고, 검색·다운로드의 두 프로세스를 통틀어 인덱스 요청이 한 번인지 확인합니다. `src/core/downloaders/os-shared/cache-manager.test.ts`는 별도 캐시 인스턴스로 다시 읽어 일반 URL·포트 URL·IPv6 URL의 v2 키와 Base64url 파일명이 유지되는지, 잘못된 키와 이전 v1 메타데이터 파일명은 제거되는지 검증합니다. 저장소의 8개 식별 필드, HTTP/HTTPS와 경로 구분자 차이가 다른 키가 되는지도 확인합니다.

`src/core/resolver/os-resolver-utils.test.ts`는 같은 값의 복제본 재사용, 저장소 설정/순서와 cache manager 참조 변경, 외부 옵션 변경으로부터의 스냅샷 분리, signal/progress 요청의 bypass를 검증합니다. `os-repository-identity.integration.test.ts`는 실제 loopback YUM 저장소·resolver·persistent cache를 연결해 같은 ID의 URL 변경이 새 endpoint를 조회하고, 같은 URL의 GPG/priority 변경이 이전 repository 정보를 재사용하지 않는지 확인합니다. 새 캐시 인스턴스로 같은 설정을 다시 읽을 때는 HTTP 요청이 늘지 않아야 합니다. fixture는 인덱스 파싱과 출처 정보 검증용이며 네이티브 RPM 설치 검증은 아닙니다.

`apt-repository-identity.integration.test.ts`는 실제 APT parser·resolver·persistent cache를 연결해 원본 URL의 trailing slash 변경이 옛 출처 정보를 재사용하지 않는지 검증합니다. component별 키 분리는 공통 캐시 단위 테스트에서 검사합니다.

```bash
bash scripts/verify-worktree.sh src/core/resolver/os-resolver-utils.test.ts src/core/downloaders/os-shared/cache-manager.test.ts src/core/resolver/os-repository-identity.integration.test.ts src/core/resolver/apt-repository-identity.integration.test.ts
```

`src/core/downloaders/apk.integration.test.ts`는 현재 OS backend API로 실제 Alpine 3.20의 `zlib`와 제공 패키지를 내려받고 APK 내부 `.PKGINFO` 및 TAR.GZ의 파일 목록을 비교합니다. 기본 의존성 포함 경로와 `--no-deps`를 구분하며, 오래된 다운로더 API 호출과 조용한 조기 성공 처리를 사용하지 않습니다. 임시 캐시·출력을 정리하며 네이티브 `apk` 설치는 수행하지 않습니다.

```bash
INTEGRATION_TEST=true bash scripts/verify-worktree.sh src/core/downloaders/apk.integration.test.ts
```

### APK 저장소 인덱스 구조 검증

`src/core/downloaders/os-shared/repo-packager.test.ts`는 생성한 `APKINDEX.tar.gz`가 인덱스 항목 하나를 담은 tar인지 확인하고, 아카이브 생성 실패 시 기존 파일 보존과 임시 디렉터리 정리를 검사합니다. `src/core/downloaders/os-shared/apk-repository-consumer.test.ts`는 생성한 아카이브를 로컬 HTTP 서버에서 제공해 실제 `ApkMetadataParser.parseIndex()`가 읽는지 검증합니다. 두 테스트는 기본 테스트에 포함되며 외부 저장소나 네이티브 Alpine 도구가 필요하지 않습니다.

메타데이터 회귀는 원본 체크섬·의존성 조건·provides·설치 크기의 JSON 저장·복원과 출력 보존, 실제 APK 파일 크기, 원본 없는 API 입력의 체크섬 변환 및 누락 메타데이터 오류를 확인합니다. 이전 APK 파싱 캐시를 다시 조회하고 스키마 2 결과를 재사용하는지도 검증합니다.

`src/core/downloaders/apk-native-consumer.integration.test.ts`는 실제 CLI로 Alpine 3.20 `zlib`를 의존성 포함 다운로드하여 서로 다른 체크섬의 APK가 최소 두 개 있는 저장소를 생성합니다. 네트워크가 없는 Alpine 컨테이너 안에서 loopback HTTP 서버로 이를 제공하고, 빈 전용 데이터베이스와 전용 저장소 목록으로 `apk update` 및 모든 생성 패키지의 정확한 이름·버전 검색을 검사합니다. 저장소 파일은 읽기 전용으로 연결하고 실행 전후 해시를 비교합니다. 패키지 설치나 저장소 설정 스크립트 실행은 이 검증에 포함되지 않습니다.

네이티브 검사는 기본 테스트에서는 skip이며 Ubuntu CI에서 별도로 실행합니다. 온라인 준비 단계에서 Alpine 3.20에 HTTP 서버용 `busybox-extras`를 포함한 임시 이미지를 만든 뒤, 저장소 소비 단계는 네트워크를 끄고 실행합니다. 명시적으로 활성화한 실행은 Linux·Docker·이미지 준비에 실패하면 오류로 종료합니다. 임시 이미지와 테스트 파일은 정리하며 호스트에 `apk`를 설치하지 않습니다.

```bash
bash scripts/verify-worktree.sh \
  src/core/downloaders/os-shared/repo-packager.test.ts \
  src/core/downloaders/os-shared/apk-repository-consumer.test.ts

DEPS_SMUGGLER_NATIVE_APK=1 bash scripts/verify-worktree.sh \
  src/core/downloaders/apk-native-consumer.integration.test.ts
```

### CLI 동시 다운로드 수 입력 검증

`src/cli/concurrency-validation.integration.test.ts`는 일반 `download`와 `os download`를 별도 CLI 프로세스로 실행해 `--concurrency 1.5`가 종료 코드 `1`과 양의 정수 안내로 거부되는지 확인합니다. 숫자로 변환하면 `1`로 반올림되는 원문 `1.0000000000000001`과 언더플로로 `0`이 되는 `.5e-999`도 같은 조건으로 검사합니다. HTTP·HTTPS 요청 횟수가 0이고 전달 출력이 생성되지 않아야 합니다. 자식 프로세스의 실행 실패·타임아웃·신호 종료는 정상적인 입력 오류로 취급하지 않습니다.

두 명령의 단위 테스트는 소수·일부만 숫자인 값·안전한 정수 범위를 벗어난 값의 사전 거부와 정상 정수 전달을 검사합니다. `0`, `-1`, `abc`는 일반 경로의 기존 값 전달과 OS 경로의 설정 fallback을 유지하는지도 확인합니다.

### CLI 다운로드 실패 종료 코드 검증

`src/cli/download-format.integration.test.ts`는 격리한 실제 CLI 프로세스에 `--format rar`를 전달해 종료 코드 `1`, 거부한 값과 지원 형식 안내, 출력 미생성을 확인합니다. CLI를 불러오기 전에 HTTP·HTTPS 요청을 차단하고 요청 횟수를 기록하므로 네트워크 호출 전에 입력 검증이 끝나는지도 검사합니다. `archive-packager.test.ts`는 두 공개 압축 메서드를 직접 호출해 잘못된 형식의 거부와 기존 ZIP·tar.gz 생성을 검증합니다.

`src/cli/download-failure-exit.integration.test.ts`는 별도 Node.js 프로세스에서 실제 CLI 엔트리포인트와 Commander 인자를 실행합니다. 부모 프로세스의 로컬 HTTP 서버가 404를 반환하고, 자식의 테스트 전용 설정이 실제 `MavenDownloader`의 저장소 주소만 이 서버로 연결합니다. 실제 다운로드 매니저가 실패 결과를 반환한 뒤 CLI가 종료 코드 `1`과 실패 원인을 남기고, 새 아카이브와 설치 스크립트를 생성하지 않는지 확인합니다. 설정·로그·출력은 임시 디렉터리로 격리하며 외부 레지스트리에 연결하지 않습니다.

`src/cli/commands/download-archive-integration.test.ts`는 다운로드 매니저와 스크립트 생성기를 경계에서 대체하고, 실제 CLI 명령 함수와 압축기를 실행합니다. ZIP/TAR.GZ 최상위의 `install.sh`·`install.ps1`, Maven 파일 상대 경로, 이전 파일 제외, 스크립트 생성 실패 시 압축물 미생성을 검사합니다.

`src/cli/commands/download.test.ts`는 전체·일부 항목 실패 분기를 빠르게 검증합니다. 다운로드 전 의존성 해결의 기본 건너뛰기 정책은 별도 동작으로 유지합니다. 실제 레지스트리 검증에는 존재하지 않는 Maven classifier와 Docker 태그의 HTTP 404, 정상 패키지 다운로드의 종료 코드와 산출물을 함께 기록합니다.

```bash
bash scripts/verify-worktree.sh \
  src/cli/download-failure-exit.integration.test.ts \
  src/cli/commands/download.test.ts
```

### 생성 설치 스크립트의 실패 집계 검증

`src/core/packager/script-aggregation.integration.test.ts`는 생성 스크립트를 실제 Bash 또는 Windows PowerShell 프로세스로 실행합니다. 기록용 실행 파일이 앞의 pip 패키지 두 개를 실패시키고 세 번째를 성공시키며, 세 항목 모두 시도됐는지와 최종 실패 목록·종료 코드·성공 배너 부재를 검사합니다. 오류 처리 옵션을 끈 경우, 여러 패키지 관리자에 걸친 실패, 도구 부재와 디렉터리 탐색 실패도 같은 계약으로 검증합니다. 모든 항목이 성공하는 대조군에서는 종료 코드 `0`과 완료 메시지를 확인합니다. 기록용 명령은 호스트에 패키지를 설치하지 않습니다.

```bash
bash scripts/verify-worktree.sh src/core/packager/script-aggregation.integration.test.ts
```

실제 CLI 검증에서는 `requests==2.32.3`, `httpx==0.27.0`, `colorama==0.4.6`을 `--no-deps`로 내려받은 뒤 새 Python 가상 환경에서 원본 설치 스크립트를 실행합니다. `--python-version`은 실행할 Python 버전과 일치시킵니다(예: Python 3.9 환경에서는 `--python-version 3.9`). 앞의 두 패키지는 누락 의존성으로 실패하고 colorama는 import가 가능해야 합니다. 스크립트는 두 실패를 요약하고 non-zero로 끝나야 하며, 의존성을 포함한 requests 대조군은 설치·import·`pip check`를 모두 통과해야 합니다.

### Docker 설치 스크립트 파일명과 실제 로드 검증

`src/core/downloaders/docker-download.test.ts`는 이미지 이름·태그 정규화와 아키텍처별 실제 반환 파일명을 확인합니다. `src/core/packager/docker-install-script.integration.test.ts`는 같은 파일명 fixture를 준비하고, 공백이 있는 폴더와 외부 작업 디렉터리에서 생성 스크립트를 실행합니다. macOS·Linux에서는 Bash, Windows에서는 PowerShell을 사용하며 Docker 기록용 대체 명령이 받은 `load -i` 인자와 실제 파일 경로를 검사합니다. 이 검증은 Docker 엔진의 이미지 로드를 대신하지 않습니다.

경로 비교에는 Node.js의 `realpathSync.native()`를 사용합니다. Windows 임시 폴더의 8.3 짧은 이름(`RUNNER~1`)과 PowerShell이 전달하는 긴 이름이 같은 실제 파일을 가리키는 경우도 동일하게 판정합니다.

Docker 엔진이 실행 중인 환경에서는 아래 명령으로 실제 로드 테스트를 실행합니다. 테스트가 만든 고유 태그의 로컬 이미지 tar를 생성 스크립트로 로드하고, Docker에서 이미지 ID를 확인한 뒤 해당 태그만 정리합니다. 외부 레지스트리 다운로드는 필요하지 않습니다. 명시적으로 활성화한 상태에서 Docker에 연결할 수 없으면 테스트가 실패하며, 기본 단위 테스트에서는 이 사례를 건너뜁니다. Ubuntu CI는 별도 단계에서 이 검증을 활성화합니다.

```bash
DEPS_SMUGGLER_NATIVE_DOCKER=1 bash scripts/verify-worktree.sh \
  src/core/packager/docker-install-script.integration.test.ts -t 'native Docker'
```

실제 CLI 다운로드 검증은 `busybox:1.36`의 `--arch amd64 --format zip`과 `--arch arm64 --format tar.gz` 출력에서 `packages/busybox-1.36.tar`, tar 내부 manifest와 config 아키텍처, 원본 설치 스크립트의 참조 경로를 함께 확인합니다. Docker가 없는 환경의 파일·스크립트 검사와 엔진을 사용한 로드 결과는 구분해 기록합니다.

### Docker 스트림 취소·일시정지 검증

`src/core/downloaders/docker-blob-downloader.test.ts`는 실제 Node `Readable` 응답과 `Writable` writer를 사용해 정상 완료, source stream 오류, writer 오류, checksum 실패를 관찰합니다. writer의 `open`·`close` lifecycle을 확인하고, writer가 열린 뒤 실패한 경우에만 부분 파일 삭제와 checksum 중단을 검사합니다. `src/core/downloaders/docker-download.test.ts`는 다운로드별 `mkdtemp` 작업 디렉터리와 tar의 pending-to-final rename 경계를 fixture로 제공하며, 기존 positional 인자 검사를 유지한 채 control 옵션이 추가될 수 있는 호출을 검증합니다.

`src/core/downloaders/docker-download-controls.integration.test.ts`는 기본 테스트에 포함됩니다. loopback registry에서 실제 Axios·orchestrator·session·progress 경로로 config와 layer를 전송하고, 일시정지·재개, 취소·재시도, 전송 중 연결 끊김을 검사합니다. 디스크 쓰기와 진행률 정지, 취소 후 다음 layer 요청 차단과 임시 파일 정리, 전달 ZIP 내부 이미지 tar의 config·layer SHA256을 확인합니다. `docker-output-controls.test.ts`는 실제 tar 생성 후 취소, 최종 경로 충돌 시 기존 파일 보존, 동일 이미지 동시 요청의 작업 디렉터리 격리를 검사합니다.

이 fixture의 layer는 전송 검증용 합성 바이트입니다. 이 테스트 결과는 실제 Electron 서비스 경로의 검증이며, packaged GUI 조작이나 Docker engine load 검증을 뜻하지 않습니다.

### Conda 설치 스크립트 오프라인 검증

`src/core/packager/conda-install-script.integration.test.ts`는 생성한 Bash와 Windows PowerShell 스크립트를 실제 프로세스로 실행합니다. 기본 회귀는 기록용 실행 파일로 pip·Conda 인자 분리, `.conda`·`.tar.bz2`의 정확한 경로, 공백·인용 문자, 루트만 포함한 목록, 환경 경로 지정, 재실행과 오류 종료를 검사합니다. 기록용 실행 파일의 성공을 실제 Conda 설치 성공으로 간주하지 않습니다. CLI와 Electron delivery pipeline 단위 테스트는 다운로드 항목의 실제 완료 경로를 `condaPackageFiles`로 전달하며, metadata filename fallback과 다른 타입의 파일이 Conda 목록에 섞이지 않는지 확인합니다.

`src/core/packager/conda-native-consumer.integration.test.ts`는 Ubuntu CI에서 이미 제공되는 Conda를 사용하는 native 검증을 별도로 실행합니다. 두 CLI 사례는 canonical Conda 생성기의 `.conda` fixture를 새 prefix에 설치하고 Python noarch `.tar.bz2` fixture를 호환 Python runtime이 준비된 prefix에 설치합니다. 두 GUI 사례는 delivery pipeline이 만든 ZIP에서 generic `.conda`를 새 prefix에 설치하고, 공개 `six 1.16.0` `.tar.bz2`를 준비된 Python prefix에 설치·import한 뒤 반복 실행과 sentinel 보존을 검사합니다. 모든 사례는 임시 prefix·캐시와 channel HTTP trap을 사용해 bundle 밖의 파일과 네트워크 의존을 드러냅니다.

```bash
DEPS_SMUGGLER_NATIVE_CONDA=1 bash scripts/verify-worktree.sh src/core/packager/conda-native-consumer.integration.test.ts
```

기본 실행에서는 native 검증을 건너뛰며, 명시적으로 opt-in한 환경에서 필수 Linux·Conda 조건이 맞지 않으면 실패합니다. 임시 prefix·캐시·설정과 `CONDA_REGISTER_ENVS=false`로 환경 등록을 격리하고, `--offline` 설치에서 channel HTTP 요청이 없는지 확인합니다. native 성공 여부는 CI 실행 결과로 판단합니다.

Python noarch 사례는 호환 runtime archive를 별도 임시 prefix에 준비하며, 필요한 archive가 없으면 구체적인 준비 오류로 실패합니다. 생성 스크립트에는 `CONDA_OFFLINE=false`를 전달해 스크립트 자체의 `--offline` 옵션을 검증하며, 환경 준비·설치·import 단계별 실행 시간을 CI 로그에 남깁니다.

임시 경로와 GUI ZIP 추출 경로에는 공백을 포함하지만 prefix의 마지막 디렉터리 이름에는 공백을 넣지 않습니다. CI의 Conda 26.7.1은 해당 이름을 환경 이름으로 검증해 공백이 있으면 설치 전에 거부합니다.

### npm 설치 스크립트 오프라인 검증

`src/cli/npm-root-resolution.integration.test.ts`는 로컬 레지스트리와 실제 tarball로 의존성 포함 CLI를 실행합니다. 버전을 생략한 직접 패키지와 전이 의존성이 모두 실제 버전으로 아카이브·manifest에 포함돼야 합니다. ZIP과 TAR.GZ를 각각 새 디렉터리에 풀고, 아카이브에 포함된 설치 스크립트만 격리된 npm 캐시·설정으로 실행해 직접 모듈과 그 의존성을 실제로 불러옵니다. 압축 외부의 스크립트는 복사하지 않으며 설치 중 레지스트리 접근이 없는지도 검사합니다. 단위 테스트도 npm `flatList`가 루트를 제외하는 실제 반환 형식을 사용하며, 버전 선택자와 요청 ID·아키텍처·메타데이터 보존을 검사합니다.

`src/cli/npm-manifest.integration.test.ts`는 로컬 레지스트리와 실제 tarball을 제공하고 별도 CLI 프로세스에서 `--no-deps` 다운로드를 실행합니다. `latest`와 고정 버전 요청 모두 ZIP의 manifest 버전이 tarball 내부 `package/package.json`의 버전과 일치하는지 확인합니다. 이 검증은 npm 설치를 실행하지 않습니다. npm 다운로더 단위 테스트는 성공 후 버전·메타데이터 갱신과 기존 입력 정보 보존, 실패 시 입력 미변경을 검증합니다.

`src/core/packager/npm-install-script.integration.test.ts`는 레지스트리에 연결하지 않고 로컬 tarball fixture로 생성 스크립트를 실제 실행합니다. macOS·Linux에서는 Bash, Windows에서는 `powershell.exe`와 해당 환경의 npm을 사용합니다. 빈 npm 캐시와 별도 설정·설치 경로를 사용하며, 공백이 포함된 경로와 scoped 전이 의존성을 설치한 뒤 Node.js에서 실제 모듈을 불러와 검사합니다. 같은 패키지의 1.x·2.x를 요구하는 두 루트가 각각 올바른 버전을 불러오는지, 명시적으로 선택한 직접 버전이 유지되는지도 검증합니다. 서로 다른 peer 버전을 요구하는 전이 플러그인과 순환 의존성도 실제 npm 설치 및 모듈 로딩으로 확인합니다. 설치 대상은 `npm-project/node_modules`이며 상위 사용자 manifest 보존과 기존 사용자 프로젝트 덮어쓰기 방지를 확인합니다. 패키지 파일 또는 필요한 의존성이 없거나 tarball이 손상된 경우에는 오류 종료와 성공 문구 부재를 확인합니다. macOS 임시 디렉터리의 `/var`→`/private/var` 경로 차이에서도 여러 버전을 설치할 수 있어야 합니다. Windows의 `NODE_OPTIONS` preload 경로는 `JSON.stringify`로 인코딩해 역슬래시가 손실되지 않도록 합니다.

위 npm 소비자 테스트는 bundle 루트에 사용자 `package.json`이 있는 경우와 없는 경우를 모두 실행합니다. 사용자 manifest가 있으면 바이트를 보존하고 해당 프로젝트를 추가 패키지로 설치하지 않아야 하며, 없으면 새로 만들지 않아야 합니다. 이는 Windows npm 10에서 `--prefix` 때문에 현재 bundle 폴더가 추가 설치 대상이 되어 발생했던 오류를 검출합니다.

`src/core/packager/gui-mixed-native-consumer.integration.test.ts`는 실제 `createDeliveryPipeline`, shared script generator, archive packager를 실행해 local fixture 기반 pip·npm 묶음을 ZIP으로 만든다. router 자체는 `electron/services/download-package-router.test.ts`에서 실제 destination을 성공 결과에 넣는지 별도로 검증한다. consumer는 생성된 ZIP만 새 디렉터리에 풀고 독립 Python venv·npm cache·loopback registry 차단 환경에서 `install.sh`를 실행한다. 직접 npm root와 전이 모듈의 `require`가 모두 성공하고 pip와 npm 설치가 모두 성공한 경우에만 완료 메시지와 종료 코드 `0`을 허용한다. npm 실패나 파일 경로 누락은 전체 성공으로 바꾸지 않는다. Windows PowerShell 실행은 해당 CI 환경에서 확인하며, 이 local fixture 테스트는 실제 공개 패키지 배포물을 사용한 검증과 구분한다.

별도 수동 검증에서는 이전 GUI 산출물의 공개 패키지를 수정된 delivery pipeline으로 다시 묶었다. 원본 출력 디렉터리를 지우고 ZIP만 새 환경에 전달한 두 번의 실행에서 `colorama 0.4.6`, `is-odd 3.0.1`, `is-number 6.0.0` 로딩과 npm 레지스트리 요청 0건을 확인했다. 이는 위 로컬 fixture 검사와 별도이며, 수정된 pipeline 산출물 검증이지 새로 빌드한 GUI 앱 자체의 실행 검증이나 Conda 설치 검증은 아니다.

### Maven 설치 스크립트 canonical 저장소 검증

`src/core/packager/script-generator.test.ts`의 canonical tree 회귀는 Maven 없이도 실행할 수 있습니다. 공백이 포함된 임시 추출 경로에서 실제 Bash subprocess(Windows에서는 native PowerShell)를 생성·실행하고, CLI `packages/<m2path>`와 GUI `packages/m2repo/<m2path>`의 JAR-only·companion POM·parent/BOM POM-only·classifier·checksum을 `MAVEN_REPO_LOCAL`에 경로·바이트 그대로 복사하는지 검사합니다. pip 파일과 flat 파일은 대상 저장소에 복사되지 않습니다. Maven native offline consumer 검증과 macOS에서 PowerShell이 없는 경우는 별도 환경 제한으로 기록합니다.

`src/core/packager/maven-install-script.integration.test.ts`는 실제 생성 스크립트를 실행해 기존 Maven 추적 기록 보존, 원본 파일에 한정한 로컬 설치 등록, 마지막 개행이 없는 기록 병합, 반복 실행과 기록 쓰기 실패를 검증합니다. Windows CI에서는 `powershell.exe`를 사용하며, 로컬에 PowerShell이 없는 경우의 Bash 성공과 구분합니다.

스크립트 폴더 밖에서 상대 `MAVEN_REPO_LOCAL`을 지정하는 경우에도 아티팩트와 추적 기록이 같은 대상에 저장되는지 검사합니다. Windows PowerShell 프로세스의 시작 지연을 고려해 subprocess 제한과 여러 번 실행하는 테스트의 전체 제한을 별도로 둡니다.

`m2repo.example` 그룹 단독 및 `example` 그룹과 함께 있는 CLI·GUI 경로도 실제 스크립트로 검증하여 그룹 이름을 GUI 저장소 폴더로 오인하거나 다른 그룹의 파일을 설치하는 회귀를 방지합니다. 모호하거나 두 구조에 분산된 원본은 설치 전에 실패하는지도 확인합니다. `.demo`처럼 점으로 시작하는 아티팩트도 파일 복사와 로컬 설치 기록에서 누락되지 않는지 검사합니다.

### Maven 다운로드 목록과 미리보기 검증

모델 POM이 `flatList`에는 있지만 `root` 실행 의존성 그래프에는 없는 응답을 사용해 화면 표시를 검증합니다. 다음 회귀는 renderer 변환과 상태·DOM을 검사하며, 실제 resolver 조회나 파일 다운로드를 실행하지 않습니다.

| 테스트 | 검증 범위 |
|--------|-----------|
| `src/renderer/pages/download-page/resolved-items.test.ts` | flatList의 부모/BOM POM 연결, 실제 원본 ID와 다운로드 메타데이터 보존, GAV·type·classifier별 그룹, 공유 POM 중복 표시 방지, 이전 응답의 순환 트리 처리, 미연결 행 표시 |
| `src/renderer/pages/download-page/hooks/use-download-page-controller.test.tsx` | 수동 의존성 확인과 `onDepsResolved` 이벤트 양쪽에서 71개 fixture 항목과 모델 POM의 그룹·ID·파일 정보 보존 |
| `src/renderer/components/DependencyTree.test.tsx` | 그래프 밖 POM 목록 펼치기와 파일 상세, 중복·기존 그래프 POM 제외, 같은 GAV의 JAR/POM/classifier 구분, 원본 실행 그래프 유지, 공유 DAG 39개 표시·참조 상세/키보드·200개씩 추가/초기화·PNG/SVG 범위 |
| `src/renderer/components/dependency-tree-model.test.ts` | 모든 부모 관계와 문맥별 자식 합치기, 버전/type/classifier, 원본 불변, 순환·깊이 10,000 입력, 초기/추가 표시 한도 |
| `tests/e2e/maven-pom-preview.spec.ts` | Chromium의 실제 의존성 확인 화면에서 전체 71개·하위 70개·POM 35개 표시, `flink-metrics-1.20.5.pom` 가시성 확인 |

공유 DAG의 실제 브라우저 전후 비교와 PNG/SVG 저장 검증은 [의존성 트리 표시와 성능](dependency-tree-performance.md)의 `scripts/profile-dependency-tree.mjs`로 재현합니다. 원본 resolver의 방문·다운로드 정책을 바꾸지 않는 UI 변환 검증입니다.

71개 fixture의 개수는 화면 회귀를 위한 고정 데이터이며 Maven Central의 실시간 의존성 개수가 아닙니다. 훅과 컴포넌트 테스트는 jsdom에서 Electron bridge 또는 트리 렌더링 경계를 모킹합니다. 그룹 상태 집계와 목록 스캔은 기존 `download-page/utils.test.ts`도 함께 확인합니다.

```bash
bash scripts/verify-worktree.sh \
  src/renderer/pages/download-page/resolved-items.test.ts \
  src/renderer/pages/download-page/utils.test.ts \
  src/renderer/pages/download-page/hooks/use-download-page-controller.test.tsx \
  src/renderer/components/DependencyTree.test.tsx
```

Playwright 회귀는 Electron bridge의 `dependency.resolve` 응답을 fixture로 대체하고 실제 Chromium에서 의존성 확인 버튼과 다운로드 목록을 검사합니다. 외부 Maven Central 호출과 파일 다운로드는 이 화면 검증에 포함하지 않습니다.

```bash
npx playwright test tests/e2e/maven-pom-preview.spec.ts --project=chromium
```

### 2. 통합 테스트

- 파일명 관례: `*.integration.test.ts`
- 실제 외부 저장소/레지스트리를 호출하는 흐름을 검증합니다.
- 보통 `INTEGRATION_TEST=true`일 때만 실행되도록 테스트 코드에서 gating 합니다.

현재 코드베이스에는 다음과 같은 통합 테스트가 포함되어 있습니다.

- `src/core/downloaders/pip.integration.test.ts`
- `src/core/downloaders/conda.integration.test.ts`
- `src/core/downloaders/maven.integration.test.ts`
- `src/core/downloaders/npm.integration.test.ts`
- `src/core/downloaders/docker.integration.test.ts`
- `src/core/downloaders/yum.integration.test.ts`
- `src/core/downloaders/apt.integration.test.ts`
- `src/core/downloaders/apk.integration.test.ts`
- `src/core/downloaders/os.integration.test.ts`

이 중 `os.integration.test.ts`는 제거된 통합 `OSPackageDownloader`를 참조하는 과거 테스트로 최상위 suite가 `describe.skip`입니다. `INTEGRATION_TEST=true`로도 실행되지 않으며, 현재 OS 실연동 검증은 개별 `yum/apt/apk.integration.test.ts`를 사용합니다. 반면 `src/cli/commands/download-session-integration.test.ts`는 내부 요청 세션 조합을 mock으로 검증하므로 환경 변수 없이 기본 테스트에 포함됩니다.

### 3. E2E 회귀 세트

- 설정 파일: `playwright.config.ts`
- 설정상 테스트 디렉터리: `tests/e2e`
- 브라우저 프로젝트: `chromium`
- 로컬 web server: `npm run dev:vite`
- 공통 mock fixture: `tests/e2e/fixtures/mock-electron-app.ts`

현재 포함 시나리오:

- `tests/e2e/search-errors.spec.ts`: 실제 위자드 자동 입력의 IPC 인증서 오류·재시도, 버전 실패·복구, HTTP 오류·파싱 실패·정상 0건 구분, 빠른 재시도 후 후보 유지, 네이티브 classifier 장바구니 보존
- `tests/e2e/settings-regression.spec.ts`: 설정 저장, SMTP 연결 테스트 호출, 새로고침 후 값 유지
- `tests/e2e/settings-cache-breakdown.spec.ts`: 패키지 타입별 캐시 통계, 강제 새로고침 인자, 실패 시 이전 값 유지·재시도와 비우기 후 재조회
- `tests/e2e/download-smoke.spec.ts`: 장바구니에서 일반 다운로드 완료 화면까지의 smoke flow
- `tests/e2e/history-email-restore.spec.ts`: 이메일 전달 히스토리 재다운로드 시 수신자 복원과 전역 설정 보존
- `tests/e2e/os-package-download.spec.ts`: OS 패키지 전용 검색/다운로드 흐름
- `tests/e2e/cart-input-regression.spec.ts`: 빈 장바구니·입력, requirements 중복·주석·파일 업로드, 최신 버전 조회 실패, package.json 오류·scoped/dev 의존성, Maven JAR/POM 구분과 저장 복원
- `tests/e2e/maven-pom-preview.spec.ts`: 의존성 해결 응답을 대체한 Chromium 화면에서 부모 POM을 포함한 전체 다운로드 목록·그룹 개수·파일명 표시
- `tests/e2e/download-cancel-retry.spec.ts`: 실제 시작·패키지 완료 상태를 기다린 뒤 취소와 새 세션 재시도를 검증

빈 다운로드 화면의 `UI-DL-003`은 `cart-input-regression.spec.ts`에서 이미 검증합니다. 일반 위자드 검색 오류·재시도는 `search-errors.spec.ts`에서 검증합니다. 홈 진입과 전달 방식 왕복 전환은 전용 E2E의 추가 후보이며, 기존 완료/히스토리 테스트가 일부 상태만 검증합니다.

구성 동작:

- 실제 Electron 프로세스를 실행하지 않고 Vite 렌더러에서 preload/API와 외부 응답을 browser-side mock/stub으로 대체합니다. 공통 fixture 외에 `os-package-download.spec.ts`는 별도 inline OS stub을 사용합니다. 실제 SMTP 접속, 압축 파일 내용, OS 설치 결과는 이 E2E 범위가 아닙니다.
- `CI`와 로컬 모두 worker `1`로 직렬 실행하며, `CI`에서는 retry `2`를 사용합니다.
- 로컬에서는 기존 `http://localhost:3000` 서버 재사용 가능
- 실패 시 screenshot, 첫 재시도에 trace 수집

설정 화면 관련 참고:

- `settings-form-utils.test.ts`는 SettingsPage 리팩터링 과정에서 form 값과 store 저장 shape 변환, SMTP 테스트 경로 분류(`ipc | browser-simulated | missing-ipc`)를 고정합니다.

로컬 준비:

- 최초 1회는 `npx playwright install chromium`으로 브라우저 바이너리를 설치해야 합니다.
- 이후 `npm run test:e2e`로 전체 회귀 세트를 실행할 수 있습니다.

## UI 수동 테스트 자산

UI 수동 검증과 E2E 전환 계획은 별도 문서로 관리합니다.

- [UI 테스트 체크리스트](./ui-testing-checklist.md): 릴리즈 전 smoke와 탐색적 QA에 바로 사용할 최소 확인 목록
- [UI 상세 테스트 케이스](./ui-testing-test-cases.md): 테스트 ID, 사전 조건, 절차, 기대 결과, 실패 기준
- [UI Playwright 전환 시나리오](./ui-testing-playwright-conversion.md): 현재 자동화 범위와 신규 E2E 후보, mock 전략
- [UI 테스트 결과 2026-04-14](./ui-testing-findings-2026-04-14.md): 당시 실행 결과와 후속 수정 이력. 최신 소스 대조 결과를 별도로 표시
- [UI 테스트 후속 수정 프롬프트 2026-04-14](./ui-testing-fix-prompt-2026-04-14.md): 해결 전 작성한 실행 프롬프트와 ASCII-art 병렬도를 보존한 역사 문서

## GitHub Actions

### `test.yml`

트리거:

- `push` to `main`, `develop`
- `pull_request` to `main`

주요 잡:

- `test`: Ubuntu/Windows/macOS + Node 24.22.1에서 `npm ci`, `npm test`, `npm run build`, CLI `--version`, `--help`
- `runtime-contract`: Ubuntu + Node 22.23.4/24.22.1에서 엄격한 engines 설치 검사와 소스·빌드·배포 형태 CLI, macOS ESM 패키징 스크립트 회귀 실행
- `lint`: `npm run lint`로 ESLint 실행
- `typecheck`: 운영 설정 두 개의 `npx tsc --noEmit`, `npx tsc --noEmit -p tsconfig.electron.json` 및 별도 `npm run typecheck:tests`
- `e2e`: Chromium 설치 후 `npm run test:e2e`, 실패 시 Playwright 보고서와 결과 artifact 업로드
- `coverage`: 전체 suite의 core 커버리지 하한 검사, 비어 있지 않은 LCOV 확인, 필수 Codecov 업로드 및 LCOV artifact 보존

coverage 잡은 `test -s coverage/lcov.info`로 누락·빈 파일을 거부합니다. Codecov action v7은 이 파일만 검색 없이 업로드하며 `fail_ci_if_error: true`로 전송·인증 실패를 CI에 반영합니다. coverage job에만 `contents: read`, `id-token: write`를 부여하고 OIDC를 사용하므로 별도 업로드 token secret은 넣지 않습니다. 업로드는 `core` flag와 `core-v8` 이름으로 구분합니다. fork PR에서는 action의 tokenless 경로를 따릅니다. [Codecov action 계약](https://github.com/codecov/codecov-action/tree/v7)

LCOV는 `core-coverage-lcov` artifact로 14일간 보존합니다. 측정 성공과 원격 전송 성공은 별개이며, PR 검증 시 파일 생성 결과와 Codecov의 실제 업로드 완료 로그를 함께 확인합니다. 과거 LCOV 미생성·업로드 오류 무시 상태의 초록색 CI를 원격 전송 성공 근거로 사용하지 않습니다.

### `release.yml`

릴리즈 워크플로우는 패키징 전에 다시 다음 검증을 수행합니다.

- `npm test`
- `npx tsc --noEmit`

그 후 Windows/macOS/Linux 패키징과 draft release 생성이 이어집니다.

세 플랫폼 모두 패키징 단계에서는 게시하지 않습니다. Windows/Linux는 `--publish never`를 명시하고 macOS는 래퍼에서 강제합니다. 설치 파일과 함께 Windows/Linux의 `*.yml`, macOS의 `*-mac.yml`, 각 플랫폼의 `*.blockmap`을 artifact로 넘깁니다. Windows/Linux 자동 게시를 끄면서 피드를 누락하면 앱의 업데이트 확인·다운로드가 깨지므로 메타데이터를 함께 전달해야 합니다.

Windows 설치 파일은 `build.win.artifactName`으로 `DepsSmuggler-Setup-${version}.${ext}`를 지정합니다. 공백이 들어간 기본 로컬 이름을 사용하면 electron-builder가 피드에 기록하는 GitHub용 이름과 최종 게시기가 올리는 파일명이 달라집니다. `node scripts/verify-update-artifacts.mjs build windows`와 `node scripts/verify-update-artifacts.mjs build linux`는 업로드 전에 피드가 참조하는 정확한 파일명(대소문자 포함), GitHub 허용 문자, 크기·SHA512, Windows blockmap과 legacy `path`/`sha512`의 일치를 검사합니다. 빌더 진단 로그인 `builder-debug.yml`은 피드 검사와 업로드에서 제외합니다.

최종 `Create Release` 단계만 `softprops/action-gh-release@v2`로 본문과 자동 생성 변경 이력, 모든 플랫폼 파일을 등록합니다. 새 릴리스는 기존 정책대로 draft이며 확인 후 게시합니다. 기존 릴리스를 재실행해도 본문이 갱신되고, 마지막 단계는 release ID로 저장된 본문이 비어 있지 않은지 검증합니다. v1은 `draft: true`일 때 같은 태그의 릴리스가 이미 있으면 본문 갱신 전에 반환합니다. 이 때문에 빌더가 빈 릴리스를 먼저 공개했던 v0.2.28~v0.2.30은 성공한 CI에서도 본문이 비어 있었습니다. [v1 구현](https://github.com/softprops/action-gh-release/blob/v1/src/github.ts), [v2 구현](https://github.com/softprops/action-gh-release/blob/v2/src/github.ts)

`bash scripts/verify-worktree.sh tests/unit/release-workflow.test.ts tests/unit/update-artifacts.test.ts tests/unit/macos-package-command.test.ts`는 조기 게시 차단·업데이트 피드 전달·본문 갱신과 검증 계약을 확인합니다. 실제 임시 파일로 Windows/Linux 피드를 검사하며 이름·대소문자 불일치, blockmap 누락, 같은 크기의 파일 변조와 잘못된 legacy 경로를 거부합니다. NSIS 파일명은 실제 electron-builder의 게시용 이름 처리에도 전달해 변경되지 않는지 확인합니다. 기존 공개 릴리스의 본문은 이 소스 변경으로 소급 복구되지 않습니다. 복구가 필요하면 해당 태그 사이의 실제 변경을 기준으로 본문을 작성하고, 태그·설치 파일을 재생성하지 않고 릴리스 본문만 수정한 뒤 공개 `releases.atom`의 해당 항목에 변경 이력이 나오는지 확인합니다.

각 OS 테스트 잡은 `ELECTRON_RUN_AS_NODE=1`로 Electron 바이너리를 실행하고 `process.versions.electron`을 설치 패키지 버전과 대조합니다. 이 모드는 버전 확인 단계에만 적용하며 Linux runner의 SUID sandbox 설정 없이도 내장 Node 버전까지 확인합니다. Electron 설치 패키지가 존재하는 것과 플랫폼 바이너리 준비가 완료된 것은 다르며, 이 단계의 다운로드 실패도 CI 실패로 처리합니다. 이 버전 확인은 GUI 실행 검증을 대신하지 않습니다. 런타임 major 갱신 시 패키징된 앱의 IPC와 updater 다운로드까지 확인하는 절차는 [런타임 지원 정책](runtime-support.md)을 따릅니다.

macOS는 DMG와 ZIP을 생성한 뒤 `node scripts/verify-macos-update.mjs build`로 안정 채널의 `latest-mac.yml`과 시험 채널의 `beta-mac.yml` 등 `*-mac.yml`을 검사합니다. ZIP 참조, DMG/ZIP 파일의 존재, 메타데이터의 크기·SHA512와 실제 파일의 일치가 필수입니다. 업데이트 피드는 `scripts/macos-update-policy.json`에 지정된 Darwin 커널 `22.0.0` 조건도 포함해야 합니다. 앱 번들의 macOS `13.0.0` 값과 혼동하지 않습니다. 파일 경로가 출력 폴더를 벗어나거나 메타데이터가 누락·손상되면 실패합니다. macOS 패키징 단계는 `--publish never`를 사용하며, 검증이 끝난 산출물과 `*-mac.yml`, blockmap을 artifact로 넘겨 최종 릴리스 단계에서 게시합니다.

회귀 테스트는 `bash scripts/verify-worktree.sh tests/unit/macos-release-artifacts.test.ts tests/unit/macos-update-support.test.ts`로 실행합니다. 실제 prepare 스크립트가 만든 피드를 AppUpdater의 OS 판정에 전달하여 Darwin 21(macOS 12)은 거부하고 Darwin 22 이상은 허용하는지 확인합니다. 기존 DMG 단독 설정과 잘못된 feed를 거절하고 실제 임시 파일의 크기·해시를 대조합니다. electron-updater의 ZIP 선택 계약도 확인하며, 서명된 앱의 설치·재시작 성공을 대신하는 검증은 아닙니다. 실제 macOS 다운로드 smoke에서는 격리 프로필의 packaged 앱에 loopback feed를 지정하고 `autoDownload=false`, `autoInstallOnAppQuit=false`로 설정해 다운로드 파일의 해시를 비교합니다. 설치 요청을 호출하지 않고 updater의 임시 서버를 닫습니다.

## 테스트 작성 원칙

- 단위 테스트는 네트워크/파일 시스템 부작용을 가능한 한 모킹합니다.
- 통합 테스트는 실제 외부 저장소 호출이 필요한 경우에만 추가합니다.
- 새 기능을 추가할 때는 구현 파일 옆에 테스트를 두는 현재 관례를 따릅니다.
- CLI/Electron 경계는 thin handler wiring 테스트와 service/helper 단위 테스트를 분리해 검증합니다.
- Electron handler 테스트는 IPC 채널 등록과 service 위임만 확인하고, package type 분기/패키징/OS 전용 흐름은 `electron/services/*.test.ts`에서 검증합니다.
- renderer 다운로드 흐름처럼 상태 전이가 많은 코드는 page 컴포넌트 전체보다 store/hook 단위 characterization test를 우선 추가합니다.
- 권한 오류는 `chmod`나 실행 사용자의 권한에 의존하지 않고 파일/전송 경계에서 재현하며, 거절 이후 불필요한 저장·삭제·발송이 발생하지 않는지도 확인합니다.
- 타이머는 fake clock 또는 명시적 완료 신호로 제어합니다. E2E 취소 테스트는 취소 버튼 표시뿐 아니라 시나리오에 필요한 다운로드 시작·완료 상태를 먼저 확인합니다.
- 실패한 테스트를 통과시키기 위해 서비스 검증을 제거하거나 테스트의 최종 결과 검증을 약화하지 않습니다.

## 현재 문서화 포인트

- 테스트 수나 개별 케이스 개수는 자주 변하므로 이 문서에서는 고정값을 관리하지 않습니다.
- 정확한 범위는 `vitest.config.ts`, `playwright.config.ts`, `.github/workflows/*.yml`을 기준으로 확인합니다.

## 관련 문서

- [아키텍처 개요](./architecture-overview.md)
- [Electron / Renderer](./electron-renderer.md)
- [IPC 핸들러](./ipc-handlers.md)


### Maven 프로젝트와 빌드 플러그인의 빈 저장소 검증

`maven-project.test.ts`, `maven-project-managed.test.ts`, `maven-lifecycle.test.ts`, `maven-surefire.test.ts`, `maven-test-runtime.test.ts`는 전체 POM의 속성·부모·관리 버전·명시/기본 플러그인·런타임 provider·JUnit engine/launcher를 검사합니다. 부모 관리 선언의 자식 속성 치환, 직접 관리·BOM 상속 우선순위, GAV/type/classifier 보존, Platform Commons 버전별 launcher 추가도 포함합니다. provider의 실제 배포 모듈과 Maven 버전별 공식 lifecycle XML을 경계에서 대체하며 네트워크 없이 실행합니다. service/IPC 테스트는 입력 검증과 오류 전달을, `cart-input-regression.spec.ts`는 Chromium에서 대상 버전 전달·플러그인 장바구니 추가·처리 중 Esc/입력 편집 차단·다중 파일의 전체 완료까지 잠금 유지·실패 시 입력 보존·기존 dependency 조각 호환성을 검사합니다.

`maven-project-native-consumer.integration.test.ts`는 `DEPS_SMUGGLER_NATIVE_MAVEN_PROJECT=1`일 때 실제 Maven Central과 설치된 Maven을 사용합니다. 기본 단위 테스트에서는 skip하며, Linux CI 단계에서 별도로 실행합니다. macOS에서도 실행할 수 있고 `MAVEN_BINARY`로 기존 Maven 실행 경로를 지정할 수 있습니다.

```bash
DEPS_SMUGGLER_NATIVE_MAVEN_PROJECT=1 bash scripts/verify-worktree.sh \
  src/core/packager/maven-project-native-consumer.integration.test.ts
```

이 검사는 POM collector → 공통 의존성 resolver → 다운로드 → 압축 → 생성 Bash 설치 스크립트를 실행한 뒤, 새 빈 local-m2를 사용하여 `mvn --offline package`로 Jupiter API와 JUnit 4의 혼합 테스트를 실제 실행합니다. 부모보다 우선하는 자식 관리 선언과 commons-text의 전이 commons-lang3 관리 버전도 별도 native fixture로 확인합니다. Jupiter API 5.10.1과 Platform Commons 1.10.2를 함께 사용해 launcher 1.10.2도 반출되는지 검증합니다. Maven의 온라인 빌드로 플러그인을 미리 준비하지 않고 사용자 `~/.m2`도 복사하지 않습니다. 대상 Maven 버전은 `mvn --version`에서 읽으며, GUI와 같은 기본 의존성 탐색 옵션을 사용합니다. 실패한 native bundle은 경로를 출력해 재현할 수 있게 남깁니다.

기존 `maven-native-consumer.integration.test.ts`는 격리 저장소에 빌드 플러그인을 미리 준비하고 라이브러리의 모든 버전 반출을 검증하는 별도 검사입니다. 새 프로젝트 검사의 빈 저장소 성공을 기존 검사의 성공으로 대체하지 않습니다.

### 검색 실패 회귀 (#173)

[검색 오류와 재시도](search-errors.md)의 명령으로 오류 분류·HTTP 상태/파싱/15초 중단·IPC 핸들러와 facade 전달·입력 경쟁 상태·버전 대체 안내를 검증합니다. `useWizardSearchFlow.async.test.tsx`는 실제 service/facade를 사용하는 훅에서 새 입력 전후의 늦은 성공/실패, 환경 변경, 초기화, Enter 중복 방지와 버전 재시도를 검사합니다. E2E는 mock Electron API 및 HTTP 응답을 사용하며 실제 사용자 네트워크 연결 자체를 검증하지 않습니다.

Maven 검색은 첫 색인의 정상 응답에서 원하는 후보가 빠지거나 0건일 때 두 번째 색인으로 보완하는지 확인합니다. 같은 좌표의 버전 선택, 서로 다른 그룹·Scala 접미사 유지, 20건 제한 전 정렬과 한쪽 조회 실패도 검사합니다. 인증서 오류·429 처리, 외부 저장소 격리, 응답 좌표 검증과 버전 정렬도 포함합니다.

```bash
bash scripts/verify-worktree.sh src/core/downloaders/maven.test.ts src/core/shared/maven-repositories.integration.test.ts src/core/shared/search-utils.test.ts
INTEGRATION_TEST=true bash scripts/verify-worktree.sh src/core/downloaders/maven.integration.test.ts -t '검색|버전 목록 조회'
npm run cli -- search opensearch-spark-35 -t maven --limit 1
```

두 번째 명령은 실제 Maven Central에서 `opensearch-spark-35_2.12`와 `opensearch-spark-35_2.13`이 모두 검색되는지, 정상 0건과 버전 목록 조회가 동작하는지 확인합니다. 마지막 명령은 CLI의 다운로드 예시에 Spark 3.5용 좌표가 표시되는지 확인하는 용도입니다.

### 설정 캐시 통계 (#182)

`cache-stats.test.ts`는 동시 요청 공유, 변경 없는 통계 재사용, 집계 도중 무효화·재집계, 실패 후 재시도, 비동기 파일 순회와 삭제·권한 오류를 검증합니다. `package-cache-stats.integration.test.ts`는 임시 디렉터리와 실제 pip/Maven/Conda 저장·삭제·만료 경로를 사용하고 HTTP만 대체합니다. 메모리 항목 수는 계속 갱신하며 Conda 통계에서 큰 repodata 본문을 읽지 않는 것도 확인합니다.

```bash
bash scripts/verify-worktree.sh src/core/shared/cache-stats.test.ts \
  src/core/shared/package-cache-stats.integration.test.ts \
  src/core/shared/pip-cache.test.ts src/core/shared/maven-cache.test.ts \
  src/core/shared/conda-cache.test.ts electron/cache-handlers.test.ts \
  src/renderer/pages/settings/use-settings-form-actions.test.ts \
  src/renderer/pages/settings/settings-form-utils.test.ts \
  src/renderer/stores/settings-store.test.ts
npm run test:e2e -- tests/e2e/settings-cache-breakdown.spec.ts tests/e2e/settings-regression.spec.ts
```

설정 훅 테스트에는 늦은 응답이 삭제·새 조회 결과를 덮어쓰지 않는 경우와 기존 저장·초기화·미저장 입력 보호가 포함됩니다. E2E는 수정된 렌더러와 mock IPC로 검증합니다. 실제 Electron 메인 프로세스와 13,000개 이상의 합성 파일을 사용하는 성능 검증은 [별도 측정 절차](settings-cache-performance.md)를 따릅니다.


### Conda/YUM 메타데이터 Worker (#185)

실제 Worker에서 캐시 TTL·304·강제 갱신·손상 복구·디스크 교체·재시작·이름별 반환과 Conda 빌드/플랫폼 선택을 검증합니다. YUM은 기존 버전 문자열·엔티티 제한·provides·파일 전달물 검사를 그대로 실행합니다. Worker client 검사는 직렬 큐·취소·비정상 종료·유휴 해제·메인 HTTP 전달을 확인합니다.

```bash
bash scripts/verify-worktree.sh src/core/shared/metadata/worker-client.test.ts \
  src/core/shared/metadata/conda-worker-race.test.ts \
  src/core/shared/conda-cache.test.ts src/core/shared/conda-utils.test.ts \
  src/core/shared/package-cache-stats.integration.test.ts \
  src/core/resolver/conda-resolver-target.test.ts src/core/downloaders/conda.test.ts \
  src/core/downloaders/os-metadata-parsers.test.ts \
  src/core/downloaders/yum-delivered-payload.integration.test.ts \
  src/core/downloaders/yum-provides-repository.integration.test.ts \
  src/core/downloaders/yum-file-provides.integration.test.ts
```

heartbeat와 Worker를 포함한 프로세스 RSS·CPU의 전후 측정은 [재현 스크립트와 한계](metadata-worker-performance.md#재현과-측정)를 참고하세요. 단위 테스트의 통과를 패키징된 Electron 앱의 성능 측정으로 대신하지 않습니다.

### Conda 이름 인덱스 miss 회귀 (#187)

```bash
bash scripts/verify-worktree.sh \
  src/core/shared/metadata/conda-worker-index.test.ts \
  src/core/shared/conda-index-consumers.test.ts \
  src/core/shared/conda-cache.test.ts \
  src/core/shared/metadata/conda-worker-race.test.ts \
  src/core/resolver/conda-resolver-target.test.ts \
  src/core/downloaders/conda.test.ts \
  src/core/shared/conda-utils.test.ts
```

`conda-worker-index.test.ts`는 production Worker handler의 스레드·캐시 경계를 모킹하고 Proxy의 `ownKeys`로 원본 열거 횟수를 셉니다. 처음 포맷별 1회 인덱싱 후 20 hit/20 miss가 추가 열거를 하지 않는지, 디스크 버전 교체·forceRefresh·TTL 만료가 데이터와 인덱스를 함께 교체하는지 검사합니다. 시간 임계값으로 성능을 판정하지 않습니다.

`conda-index-consumers.test.ts`는 실제 Worker에서 임시 디스크 데이터를 읽고 조회합니다. 같은 참조를 resolver와 downloader에 제공해 platform miss → noarch, resolver의 Python/CUDA/버전/build 조건과 downloader의 최고 build 선택 차이를 보존하는지 확인합니다. 별도 raw 입력은 인덱스 없이 그대로 반환되고 소비자의 전체 열거 fallback이 유지되는지 계수합니다. 외부 HTTP/API는 호출하지 않습니다. 기존 cache/race 테스트는 실제 디스크 교체·삭제와 Worker 종료 후 재조회 계약을 함께 검증합니다. [상세 조회 계약](shared-conda.md#이름-인덱스의-hitmiss와-호환-경로-187)을 참고하세요.

### GUI OS 동시 다운로드 (#188)

#189의 `electron/services/download-progress-os.test.ts`는 가상 시계로 150ms 최신 값 병합, 전환/완료/flush, 취소·새 세션 정리를 검증합니다. 아래 통합 테스트는 오류 창 전 최신 값 전달, 실제 emitter의 완료/취소 후 예약 전송과 늦은 패키징 콜백 차단도 검사합니다. 전송 호출 수 비교는 [별도 재현 스크립트](os-progress-performance.md#재현과-측정)를 사용하며 Electron IPC/React 비용과 구분합니다.

[동시 실행 문서](os-download-concurrency.md#검증과-한계)의 검증 명령은 실제 orchestrator·pool·BaseOSDownloader·스트림·파일 시스템에 12개/50ms 응답을 제공해 설정 1/3/6과 최대 활성 전송 수가 같은지 검사합니다. 취소 또는 한 슬롯의 예외 후 나머지 스트림의 종료를 지연시켜 staging이 먼저 삭제되지 않는지 확인합니다. 파일명이 같은 병렬 입력도 슬롯별 임시 폴더로 격리됩니다.

router 테스트는 동시 오류의 재시도/건너뛰기 응답 연결, 취소 신호, 오류 창 실패 후 대기 창 억제를 검증합니다. orchestrator 회귀는 기존 성공/실패/skip·출력 정리와 초기화/정리 실패 후 다음 세션을 확인합니다. pool·화면 검증은 완료 순서와 독립적인 결과 순서, 고정된 표시 패키지, 완료 수·활성 수, 종료 뒤 늦은 콜백 무시를 검사합니다. 실제 Electron native dialog나 외부 네트워크 속도를 측정한 결과는 아닙니다.

`electron/download-handlers.test.ts`의 취소 회귀는 동시성 1/3을 각각 사용합니다. 순차 실행에서는 첫 성공 뒤 취소가 발생하지만, 병렬 실행에서는 첫 성공 결과를 기록하기 전에 취소될 수 있습니다. 두 경우 모두 성공 산출물이 없으며 각 skipped 목록과 출력물 미생성 경고를 확인합니다.

### 다운로드 목록·로그 렌더 제한 (#190)

`src/renderer/pages/download-page/components/download-lists.test.tsx`는 실제 Ant Design으로 그룹·의존성·로그의 행 제한, 마지막 항목 접근, 오류 상세와 최신 대상 재시도, 전체 집계, 페이지/접힘 유지와 로그 초기화를 검증합니다. 동일 객체 내용의 getter 관찰로 변경 없는 행·로그 재처리를 검사하며 일반 진행 10행/결과 전체 표 계약도 구분합니다. 기존 utils/resolved-items/download-store/controller 회귀를 함께 실행합니다.

`node scripts/profile-download-lists.mjs c72a765 /tmp/download-list-profile`은 앱 빌드 없이 production 브라우저 fixture를 실행합니다. 3회 갱신 시간·초기 렌더·layout·DOM 수와 캡처를 기록하고 마지막 페이지 재시도/로그 접근을 확인합니다. [결과 및 범위](download-list-performance.md)를 참고하세요.

`tests/e2e/maven-pom-preview.spec.ts`는 의존성 70개를 10개씩 7페이지로 순회하며 전체 파일명 순서와 부모 POM 35개, 71개 기준 집계가 보존되는지 확인합니다. 전체 항목을 한 번에 DOM에 만드는 과거 기대값을 사용하지 않습니다.

### npm 저장 파일 스트림 검증 (#191)

```bash
bash scripts/verify-worktree.sh src/core/downloaders/npm-integrity-streaming.test.ts src/core/downloaders/npm.test.ts src/core/downloaders/npm-download.test.ts src/core/downloaders/lang-shared/base-language-downloader.test.ts
```

실제 파일의 여러 알고리즘·복수 SRI 후보와 불일치, malformed/빈 SRI, 미지원 알고리즘, 파일 누락·읽기 오류의 false 반환과 reader 종료를 검사합니다. loopback HTTP로 저장 완료 후 검증, SRI와 SHA1의 배타적 선택, 검증 실패 파일 삭제를 확인합니다. 크기별 메모리·timer 비교는 `node scripts/profile-npm-integrity.mjs cf10291`로 별도 실행하며 [측정 범위와 CPU/메모리 tradeoff](npm-integrity-performance.md)를 함께 읽어야 합니다.

## 장바구니 bulk 저장 회귀

`cart-store.test.ts`와 `cart-bulk-add.test.ts`는 실제 store에서 2,000개 추가의 구독 알림·persist 1회, 빈/전부 중복 입력의 0회와 실제 추가 수를 검증합니다. Maven 기본 type/원문 문자열·JAR/POM, 이름 대소문자, 옵션을 동일성에 추가하지 않는 규칙, 기존 항목·입력 내 최초 항목 우선과 순서·ID·옵션 보존을 포함합니다.

`cart-bulk-add.spec.ts`는 Chromium에서 파일 재입력, 일부 파일 파싱 실패, 이력 복원의 저장 횟수와 실제 신규 수 안내를 검사합니다. 기존 `cart-input-regression.spec.ts`, `history-email-restore.spec.ts`로 latest 실패 대체값·파싱 오류·JAR/POM·전달 설정 복원을 함께 확인합니다. 실제 production store/localStorage의 전후 측정과 mock 경계는 [장바구니 일괄 추가](cart-bulk-add.md)를 참고하세요.

## npm 대기 큐 순서 회귀

`npm-dependency-queue.test.ts`는 depth/parentPath/삽입 순서, 삽입·소비 교차, Unicode 경로, 초기화와 10,000개 비교 횟수를 검사합니다. `npm-queue-equivalence.test.ts`는 실제 공개 resolver에 기존 stable sort+shift 큐를 비교 기준으로 주입해 처리 순서·전체 결과·최종 버전·hoistedPath·충돌을 대조합니다. dev/optional/peer, preferDedupe, nested, 최대 깊이, 의도된 방문 키 중복 제거와 재사용을 포함합니다. `npm-resolver.test.ts`도 함께 실행합니다.

네트워크/버전 service만 대체한 실제 resolver의 규모별 비교는 [npm 큐 순서와 성능](npm-queue-performance.md)의 스크립트로 재현합니다. 일반 프로젝트의 직접 의존성이 1만 개라고 가정하거나 시간 임계값으로 회귀를 판정하지 않습니다.

## 시작 버전 조회 공유 회귀

`electron/version-startup-sharing.integration.test.ts`는 실제 handler 등록·preloader·fetcher를 연결하고 지연 transport로 두 시작 경로와 조기 Python/CUDA IPC를 겹칩니다. 종류별 호출 1회, 동일 Promise와 완료 캐시 재사용, TTL 만료, 실제 파일 캐시 읽기 공유를 확인합니다. 하드코딩/만료 캐시 fallback resolve 뒤 fetcher 재조회, 기존 IPC fallback 세션 유지, 예외 reject 뒤 pending 해제도 포함합니다. 기존 `version-fetcher.test.ts`, `version-preloader.test.ts`, `version-handlers.test.ts`를 함께 실행합니다.

실제 외부 네트워크를 호출하지 않는 전후 요청 수 재현은 [Python/CUDA 버전 조회 공유](version-request-sharing.md)의 `scripts/profile-version-preload.mjs`를 사용합니다. preloader의 success를 원격 조회 성공으로 해석하거나 IPC fallback 자동 회복을 구현했다고 주장하지 않습니다.

## Node2Shell 런타임 회귀

`src/cli/runtime.test.ts`는 패치 하한 직전/직후와 지원하지 않는 major를 검사합니다. `runtime.integration.test.ts`는 실제 소스 CLI 프로세스에 이전 Node 버전 식별자를 주입하고, 명령 실패와 로컬 저장소 HTTP trap의 요청 0회를 확인합니다. 또 오래된 Electron 메타데이터로 개발 사전 검사를 실행해 lockfile 불일치가 시작 전에 거부되는지 검사합니다. 악성 Brotli 입력은 사용하지 않습니다.

`maven-repository-connection.test.ts`는 정상 Brotli 본문을 보내는 로컬 서버에서 URL 연결 테스트가 `createBrotliDecompress`를 호출하지 않는지 확인합니다. 입력 주소 연결 확인은 본문이 필요 없으므로 `decompress: false`이며 다른 다운로드·메타데이터 요청의 보안은 패치된 런타임이 담당합니다.
