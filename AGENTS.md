# AGENTS.md

React + Tailwind 레포를 KRDS(디지털 정부서비스 UI/UX 가이드라인) 기준으로 검사하는 CLI. 일반 TypeScript(Node ≥ 24, ESM)이고 프레임워크는 쓰지 않는다.

## Commands

pnpm만 쓴다. 작업 전 [기여 지침](./CONTRIBUTING.md)을 확인한다. 변경 완료 후 `pnpm verify`를 실행하고 실패·생략 항목을 보고한다.

- `pnpm verify:quick` — 타입·린트·카탈로그·기준 대장 테스트
- `pnpm verify:rules` — 판정 개정과 세 엔진의 정상·위반 fixture 검증
- `pnpm verify:golden` — 로컬 대상 경로가 필요하다. 공개 CI에서 실행하지 않는다.

- `pnpm test:coverage` · `pnpm verify:determinism` · `pnpm verify:release` — 커버리지, 출력 재현성, 오프라인 배포 검증
- 대장 변경 시 담당자가 확인한 근거와 검토 상태만 기록한다. `pnpm standards:record`로 이력을 추가하고 과거 기록을 보존한다.
- `pnpm test` — Vitest(`src/**/*.test.ts`)
- `pnpm typecheck` · `pnpm lint` · `pnpm format`
- `pnpm build` — `tsconfig.build.json`(테스트 제외)으로 `dist/`에 낸다

## 판정은 결정적이다

이 도구가 있는 이유가 **같은 코드에 언제나 같은 결과**다.

- 규칙의 정본은 `src/catalog/rules.ts` 하나다. 엔진·보고서·문서가 모두 이것을 읽는다. 규칙을 엔진 안에 따로 적지 않는다.
- **외부 API는 절대 호출하지 않는다**(LLM·원격 서비스·텔레메트리 모두). 네트워크는 사용자가 `--url`로 준 대상 앱에만 붙는다. 근거 URL(`basis.url`)은 보고서에 적기만 하고 가져오지 않는다.
- 판정에 LLM·점수·휴리스틱 임계값을 쓰지 않는다. 사람이 봐야 하는 것은 `engine: 'manual'`로 싣고 자동 판정에 섞지 않는다.
- 규칙 수정 시 판정 영향과 개정번호를 검토한다. `pnpm rules:record`로 검증 기록을 생성한다. 규칙을 검증 기록에서 읽어 실행하지 않는다.
- 화면 테스트는 실제 서버로 프록시하지 않는 격리된 앱에서만 수행한다. 앱의 프록시 설정을 실행 전에 확인한다.
- 위반의 식별자는 줄 번호가 아니라 `규칙 ID + 파일 + 코드 조각 해시`다. 출력은 늘 정렬한다.

## 검사 대상의 코드를 이 레포에 넣지 않는다

원격은 GitHub다. 첫 검사 대상(law 프론트엔드)은 회사 보안정책으로 GitHub에 올리지 않는 코드다.

- fixtures는 대상의 코드를 옮기지 않고 같은 패턴을 새로 지어 쓴다.
- 대상 레포의 골든 기대값은 대상 레포 쪽에 두고, 로컬 경로 환경변수가 있을 때만 돈다.

## 관례 (law 프론트엔드와 같다)

- 타입은 `type`(`consistent-type-definitions`), 삼항 중첩 금지, 없음은 `null`(`undefined`는 엔진이 돌려준 것을 견줄 때만 — 테스트는 예외).
- 배럴(`index.ts`) 없이 정의한 파일을 직접 import한다. ESM이라 상대 경로에 `.js`를 붙인다.
- 주석은 한 줄, **왜**만 적는다.

## law 골든

PowerShell에서 `$env:KRDS_GOLDEN_LAW='C:\dev\law\frontend'`를 지정한 경우에만 골든 테스트가 돈다. 대상 작업 트리의 `krds-golden.json`을 읽고 소스는 `commit`에서 가져온다. `krds.config.json`은 `configCommit`에서 읽으며 생략 시 골든 파일이 마지막으로 변경된 커밋을 쓴다.
`snapshot`은 전체 식별자 목록이다. 규칙 판정을 바꾸면 깨지는 것이 맞다 — 바뀐 위반이 의도한 것인지 본 뒤에만 다시 기록한다. 골든을 law의 새 커밋으로 옮길 때도 다시 기록한다.
