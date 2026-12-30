# krds-audit

React·Tailwind 프로젝트의 소스, CSS, Chromium 화면을 검사하는 로컬 CLI다. KRDS와 웹 접근성 근거, 공공 SI 검수 항목을 함께 기록한다. 자동 검사의 한계와 수동 확인 사항은 보고서에서 확인한다.

## 설치와 첫 실행

Node.js 24 이상과 pnpm 11.17.0을 사용한다. 저장소 루트에서 실행한다.

```powershell
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm build
pnpm exec node dist/cli/bin.js check ./fixtures/projects/public --format 'md,json,sarif' --out ./reports/demo
```

위 명령은 정적 코드와 CSS를 검사한다. `reports/demo/krds-report.md`에서 결과를 읽는다. 화면까지 시험하려면 `pnpm verify:rules`를 실행한다. 테스트가 합성 화면을 로컬 서버에 띄우고 종료한다.

## 프로젝트에 적용하기

1. [대국민 서비스](./fixtures/projects/public/krds.config.json) 또는 [내부 업무](./fixtures/projects/internal/krds.config.json) 예제를 참고해 대상 루트에 `krds.config.json`을 작성한다.
2. 화면 검사 전에 대상 서버의 외부 프록시를 끄고 시험 데이터를 준비한다. `--url`에는 앱이 열리는 기본 경로를 포함한다.
3. `check`로 신규 위반을 확인하고, 사업 정책이 있으면 `verify-evidence`로 미실행과 증빙 누락을 확인한다. 종료 코드는 0 완료, 1 차단 항목 존재, 2 실행·설정 오류다.

```powershell
pnpm exec node dist/cli/bin.js check ./frontend --url http://127.0.0.1:4173/portal --format 'md,json,sarif'
pnpm exec node dist/cli/bin.js verify-evidence ./frontend --url http://127.0.0.1:4173/portal --out ./reports/evidence
```

## 화면 범위와 회귀 비교

```powershell
pnpm exec node dist/cli/bin.js routes ./frontend --format 'md,json' --out ./reports/scope
pnpm exec node dist/cli/bin.js compare ./previous/krds-report.json ./current/krds-report.json --format 'md,json' --gate required-new --out ./reports/diff
```

`routes`는 소스의 경로 후보와 등록 화면을 정적으로 대조한다. `compare`는 같은 검사 범위에서만 신규·해소·지속을 계산한다. [화면 규칙과 명령 사용법](./docs/runtime-review.md)을 참고한다. 정책을 지정한 기존 사업은 판정 변경을 검토한 뒤 `policy.catalogVersion`을 `2.1.1`로 맞춘다.

## 개발과 기준 관리

- [기여 및 테스트 절차](./CONTRIBUTING.md)와 [에이전트 작업 지침](./AGENTS.md)
- [기준 갱신, 증빙, 기준선 및 폐쇄망 설치](./docs/standards-usage.md)
- [카탈로그](./src/catalog/rules.ts)와 [근거 문서](./src/catalog/basis.ts)

`pnpm verify`는 코드와 합성 예제를 검증한다. 기준 대장의 실제 검토 상태는 `pnpm --silent standards:status -- --as-of 2026-12-30`처럼 사업 기준일을 지정해 확인한다. 제공한 대장은 승인 대기 상태다.

[원문 반입과 검토 예제](./docs/standards-usage.md#원문-반입과-검토-목록)에 따라 `standards:intake`로 후보 대장을 만들고 `standards:review`로 개정 영향을 확인한다. 원문은 로컬에서 해시만 계산한다.

```powershell
pnpm --silent standards:review -- --as-of 2026-12-30
```

검토할 항목이 남아 있으면 종료 코드 1과 함께 JSON 목록이 출력된다.

## 회귀 및 배포 검증

```powershell
pnpm test:coverage
pnpm verify:determinism
pnpm --silent standards:history
pnpm verify:release
```

[검증 기준](./CONTRIBUTING.md)과 [대장 변경·배포 절차](./docs/standards-usage.md)를 확인한다. 배포 검증에는 로컬 pnpm 캐시와 Chromium, tar가 필요하다.
