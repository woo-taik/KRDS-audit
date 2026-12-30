# 개발과 검증

## 작업 흐름

`src/config`에서 설정을 읽고 `src/catalog/resolve-scope.ts`에서 적용 범위를 정한다. `src/cli/run-check.ts`가 정적·CSS·화면 엔진을 실행한다. `src/report`에서 식별자와 기준선을 비교해 Markdown·JSON·SARIF를 생성한다. `src/standards`는 로컬로 반입한 자료의 개정 영향을 분석한다.

| 명령                 | 실행 범위                                          |
| -------------------- | -------------------------------------------------- |
| `pnpm verify:quick`  | 타입, 린트, 카탈로그와 기준 변경 테스트            |
| `pnpm verify:rules`  | 개정 기록, fixture 구조, 세 엔진 규칙별 검출 결과  |
| `pnpm verify`        | 타입, 린트, 전체 테스트, 배포 빌드를 순서대로 실행 |
| `pnpm verify:golden` | 로컬 전용 골든. 경로 미설정 시 실패                |

Node와 Chromium 설치는 [README](./README.md)를 따른다. PR과 main 푸시에서 GitHub Actions가 타입·린트·커버리지를 포함한 전체 테스트와 빌드를 실행한다. 원격 병합 차단은 저장소 관리자가 `verify` 작업을 필수 검사로 지정할 때 적용된다.

## 커버리지와 결정성

- `pnpm test:coverage`가 V8으로 제품 코드의 구문 90%, 분기 84%, 함수 92%, 줄 92% 이상을 요구한다. 초기 로컬 측정값에서 소폭 여유를 뒀다. 테스트와 테스트 헬퍼, 타입 선언은 제외한다. `coverage/index.html`과 `coverage/coverage-summary.json`을 확인한다. CI가 결과를 14일간 보관한다.
- `pnpm verify:determinism`은 같은 서버와 입력에서 두 사업 예제의 출력 형식 순서를 바꿔 Markdown·JSON·SARIF와 기준선의 바이트를 비교한다. 별도의 고정 예제로 세 보고서의 전체 직렬화 결과를 검사한다.
- 의도한 보고서 계약 변경에만 `pnpm exec vitest run src/report/determinism.test.ts -u`를 실행한다. `src/report/snapshots`의 변경을 직접 대조하고 근거를 PR에 남긴다.
- `pnpm verify:release`는 임시 경로에 배포 패키지를 풀고 고정 lockfile로 오프라인 설치한 뒤 두 CLI와 로컬 Chromium 재검사를 실행한다. [운영 절차](./docs/standards-usage.md)에 따라 승인 상태를 별도로 확인한다.

## 규칙 변경

1. `src/catalog/basis.ts`에서 문서 판과 조항을 확인하고 `src/catalog/rules.ts`에서 판정·적용 조건·담당·증빙을 선언한다. 사람이 판단할 부분은 수동 항목으로 둔다.
2. 자동 규칙은 엔진에 등록하고 `fixtures/<engine>/<ID에서 krds/ 제외>` 아래에 합성 예제를 추가한다. [정적](./fixtures/static/README.md)과 [CSS](./fixtures/css/README.md)는 fail 파일의 위반 줄에 ✗를 표시한다. [화면](./fixtures/runtime/README.md)은 fail의 expect에 위치를 적고 pass는 빈 배열을 쓴다.
3. 판정이 달라진 규칙의 `revision`을 올리고 카탈로그 판을 변경한다. 설치 판을 지정한 합성 프로젝트와 관련 테스트도 함께 갱신한다. 폐지 ID는 `RETIRED_RULES`에 이유와 대체 관계를 남긴다.
4. 변경을 검토한 뒤 `pnpm rules:record`로 `standards/rule-lock.json`을 갱신한다. 판정 기록을 직접 편집하지 않는다. `pnpm verify:rules`와 `pnpm verify`를 실행하고 PR에 변경 이유와 검증 결과를 적는다.

판정 기록은 적용 조건·수준·파라미터, 규칙별 구현 파일, axe 그룹과 공통 구현, 확대 헬퍼, 수동 절차와 증빙을 비교한다. 제목·고칠 방법 수정은 개정 대상에서 제외한다. 구현 파일은 줄바꿈을 정규화해 비교하므로 주석 변경에도 차이가 생긴다. 다른 공통 헬퍼와 의존성 변경은 영향을 받는 규칙과 테스트를 별도로 검토한다.

검증 시 작업 트리의 기록과 Git 기준판을 함께 확인한다. 로컬 기본값은 HEAD이고 CI에서는 PR 대상 커밋 또는 푸시 직전 커밋이다. `KRDS_RULE_BASE`로 비교할 전체 커밋 ID를 지정할 수 있다. 최초 도입 시 이전 기록이 없으면 현재 기록과 카탈로그를 대조한다.

## 로컬 골든

```powershell
$env:KRDS_GOLDEN_LAW='C:\dev\law\frontend'
pnpm verify:golden
Remove-Item Env:KRDS_GOLDEN_LAW
```

대상 저장소의 `krds-golden.json`에 소스 커밋, Tailwind 판, 규칙별 기대 판정, 필수 검출, 전체 식별자 목록을 보관한다. `configCommit`에 설정이 존재하는 전체 Git 커밋 ID를 지정할 수 있다. 생략하면 골든 파일이 마지막으로 변경된 커밋의 설정을 읽는다. 새 골든을 기록할 때는 설정 커밋을 명시한다. 해당 커밋을 읽을 수 있는 Git 이력과 고정된 Tailwind 설치가 필요하다.

골든 실패 시 소스·설정·의존성·규칙 판부터 대조하고 차이를 확인한 뒤 대상 저장소에서만 기대값을 갱신한다. 비공개 코드, 보고서와 실제 증빙은 공개 CI 및 PR에 포함하지 않는다. 화면 테스트는 외부 프록시가 없는 격리 환경에서 수행한다.
