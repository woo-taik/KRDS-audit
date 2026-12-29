# krds-audit 0.2.0 운영 방법

카탈로그 1.0.0 · 보고서 스키마 2 · 기준선 v1 읽기, v2 읽기·생성

## 개정 확인

레포에서 Node 24 이상과 pnpm 11.17.0을 사용한다. 설치 후 아래 명령으로 확인한다. 각 명령은 로컬 빌드 결과를 사용하고 공지 URL이나 근거 URL에 접속하지 않는다.

```powershell
pnpm --silent standards:catalog
pnpm --silent standards:diff -- fixtures/standards/previous.json fixtures/standards/candidate.json
pnpm --silent standards:status -- --as-of 2026-12-29
```

- `catalog`는 카탈로그의 규칙별 판정 개정번호, 적용 조건, 문서 판·조항, 추가 확인 사항을 출력한다. `pnpm build` 시 검증한 명세가 `dist/catalog/manifest.json`에도 생성된다.
- `diff`는 두 대장을 읽고 추가·누락·첨부 교체·조항 변경 후보를 출력한다. 예제는 식별자·푸터·로그인 세 건이 모두 미매핑이다. `unmapped`는 구현 필요 여부를 사람이 검토해야 한다는 뜻이다. `brokenReferences`는 대장에 없는 참조 문서, `issues`는 실패 또는 원본 해시 누락을 나타낸다. 새 문서의 조항이 없으면 `documentWide`로 표시한다. 변경 후보가 있어도 분석을 완료하면 종료 코드 0이다.
- `status`의 날짜는 필수다. 날짜 뒤에 로컬 파일 경로를 추가할 수 있고, 기본값은 현재 디렉터리의 `standards.json`이다. 검토 대기, 확인 실패, 기한 경과, 확인 기록·원문 해시 누락, 승인 판과 설치 판 불일치는 종료 코드 1이다. 예정 상태만 있으면 0이다. 명령 사용법·입력 오류는 2다.
- 제공한 대장은 검토 시작용이다. **기본 대장은 미확인 상태로 종료 코드 1**이 정상이다. 실제 규칙에 연결된 문서는 KRDS와 WCAG이며, KWCAG·공공 SI 자료를 대장에 추가해도 자동 판정은 바뀌지 않는다. `installedEdition`은 참조 판을 가리키며 원문 전체 검증이나 인증 완료를 의미하지 않는다.

## 로컬 대장 작성

같은 시점의 문서별 기록을 JSON 배열로 저장한다. 단일 객체도 받는다. 직전 대장을 보존하고 후보 사본에서 항목을 갱신한다. 승인된 외부 공지 수신 또는 담당자 확인 뒤에만 자료를 반입한다. 반입 이후의 외부 변경은 알 수 없다.

| 필드                                              | 사용법                                                                                                                                                                                                                  |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sourceId`, `edition`, `noticeUrl`, `state`       | 필수다. 출처 ID는 한 목록에 한 번만 쓴다. 판은 문자열, 주소는 HTTPS다. 상태는 `pending`, `approved`, `no-impact` 중 하나다.                                                                                             |
| `announcedOn`, `documentAsOf`, `effectiveFrom`    | 공지일, 자료 기준일, 시행일이다. 날짜는 YYYY-MM-DD 형식이며 모르면 null이다.                                                                                                                                            |
| `attachmentSha256`                                | 반입한 원문 파일을 `(Get-FileHash -Algorithm SHA256 -LiteralPath .\guide.pdf).Hash.ToLowerInvariant()`로 계산한 값이다. 해시가 없으면 pending만 허용한다. 도구는 입력한 해시를 비교하며 원문을 가져오지 않는다.         |
| `changes[]`                                       | `clause`는 카탈로그와 일치하는 조항 키다. 새 조항도 기록한다. `page`, 조항별 `sha256`, 인용하는 별표의 `references: [{sourceId, clause}]`를 추가할 수 있다. 조항 해시가 없으면 변경 문서에 나열한 조항을 모두 검토한다. |
| `checkedOn`, `checkDue`, `failure`                | 마지막 성공일, 다음 확인 기한, 확인 실패 사유다. 실패한 경우 성공일을 유지한다.                                                                                                                                         |
| `approvedEdition`, `reviewerRole`, `reviewReason` | 승인 판, 검토자 역할과 판단 사유다. 후보 검토 중에는 기존 승인 판을 기록한다. approved이면 관측 판을 승인 판으로 사용한다.                                                                                              |

검토자는 영향 목록의 규칙과 fixture를 확인한다. 판정·예외·대상 변경 시 `src/catalog/rules.ts`에서 해당 규칙의 `revision`을 올리고 의미가 달라진 ID는 `RETIRED_RULES`에 대체 관계와 사유를 남긴다. 근거만 정정하면 판정 번호는 유지한다. 릴리스마다 카탈로그 판을 갱신한다. 대장과 승인 기록은 검사할 때 읽지 않는다.

## 검사와 기준선 전환

```powershell
pnpm build
pnpm exec node dist/cli/bin.js check ./frontend --format 'md,json,sarif'
pnpm exec node dist/cli/bin.js check ./frontend --url http://127.0.0.1:5173 --format 'md,json,sarif' --update-baseline
```

1. 대상의 `krds.config.json`을 읽는다. 화면을 검사할 때는 해당 앱 주소를 명시한다. 파일을 찾지 못한 정적 검사와 빈 CSS 목록은 검사 안 함이다. 화면이 설정된 경우 해당 규칙이 모두 제외되지 않았다면 기준선 생성에 `--url`이 필요하다.
2. v1은 기존 식별자와 새 식별자를 구분한다. 사라진 ID는 과거 범위를 확인할 수 없어 미비교로 유지한다. v2는 같은 대상·규칙·판정 개정번호·엔진 판·범위일 때만 해소를 집계한다. 보통 화면은 경로와 폭별, 시나리오는 설정 단위로 비교한다.
3. 보고서의 `trace`에 카탈로그 판·해시와 검사 범위를 기록한다. `baseline.skipped`는 비교하지 못한 이전 범위, `uncompared`는 그 식별자, `needsReview`는 재검토할 현재 범위다. 비교 불가 위반은 `isNew: null`로 남는다. SARIF의 실행 정보는 `runs[0].properties`에 있다.
4. 기준선이 없으면 전체 위반, 있으면 새 위반이나 재검토 범위에 남은 위반이 있을 때 검사 종료 코드가 1이다. 수동 검토와 미실행은 별도로 확인한다. 기준선 생성 성공은 0이다.
5. `--update-baseline`은 최초에만 설정 경로에 직접 쓴다. 기존 파일이 있으면 비교 결과와 함께 `<기존 경로>.candidate`를 생성한다. 기존 후보가 있으면 종료 코드 2로 중단한다. 승인 전에는 후보를 기존 기준선으로 바꾸지 않는다. 승인 시 이전 패키지·설정·기준선을 함께 백업하고 후보를 설정 경로로 교체한다. 복구 시 세 파일을 같은 판으로 되돌린다.

## 폐쇄망 검증

`pnpm build` 후 `pnpm pack --pack-destination <배포폴더>`로 만든 tgz와 같은 커밋의 `pnpm-lock.yaml`을 함께 옮긴다. 동일한 pnpm 저장소 캐시와 화면용 Chromium은 별도로 준비한다. tgz 단독 설치는 간접 의존성의 판을 다르게 해석할 수 있다.

다음 명령은 배포 폴더에서 별도의 빈 검증 폴더를 사용한다. 설치된 CLI를 직접 실행하므로 TypeScript 컴파일이 필요 없다.

```powershell
New-Item -ItemType Directory -Path ./verify
tar -xf ./krds-audit-0.2.0.tgz -C ./verify
Copy-Item -LiteralPath ./pnpm-lock.yaml -Destination ./verify/package
Set-Location ./verify/package
pnpm install --offline --prod --frozen-lockfile --ignore-scripts
pnpm --config.verify-deps-before-run=false exec node dist/cli/bin.js --version
pnpm --config.verify-deps-before-run=false exec node dist/standards/cli.js status --as-of 2026-12-29
```

프로젝트 의존성으로 설치하면 `pnpm exec krds-audit`과 `pnpm exec krds-standards`도 사용할 수 있다. 외부 대장을 사용할 때는 승인한 파일 경로를 명시한다.
