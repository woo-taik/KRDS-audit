# krds-audit 0.6.0 운영 방법

카탈로그 2.1.1 · 보고서 스키마 3 · 기준선 v1 읽기, v2 읽기·생성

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
- 제공한 대장은 검토 시작용이다. **기본 대장은 미확인 상태로 종료 코드 1**이 정상이다. KRDS·WCAG·KWCAG·편의성·공공 SI 문서의 판과 조항이 카탈로그에 연결돼 있다. 대장 갱신만으로 설치한 판정 코드는 바뀌지 않는다. `installedEdition`은 참조 판을 가리키며 원문 전체 검증이나 인증 완료를 의미하지 않는다.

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

## 원문 반입과 검토 목록

저장소 루트에서 다음 합성 예제를 실행한다. 실제 작업에서는 원문과 후보 정보를 저장소 밖에서 관리한다. `intake`는 현재 디렉터리의 `standards.json`에 한 문서를 병합한 후보 대장을 새 파일로 쓴다.

```powershell
New-Item -ItemType Directory -Force ./reports/intake
pnpm --silent standards:intake -- ./fixtures/standards/intake.json ./fixtures/standards/attachment.txt ./reports/intake/candidate.json
pnpm --silent standards:review -- --as-of 2026-12-30 ./standards.json ./reports/intake/candidate.json
pnpm --silent standards:review -- --as-of 2026-12-30
```

1. 후보 정보에는 `pending` 한 건과 해당 판의 메타데이터, 검토할 조항을 입력한다. 도구는 원문 바이트의 SHA-256을 계산한다. 독립적으로 확보한 `attachmentSha256`을 입력하면 일치해야 하며, 생략하면 `compared: false`로 표시한다. 해시 계산만으로 발행처의 진위나 개정 내용을 확인할 수 없다. 빈 파일, 링크, 이미 존재하는 출력 경로는 거부한다. 재실행할 때 새 파일명을 사용한다.
2. 같은 출처의 기존 승인 판은 유지하고 확인일·기한·검토자·사유는 초기화한다. 원문은 복사하지 않는다. 후보 대장에는 입력한 문서 정보와 해시가 들어가므로 공유 전 검토한다. 여러 건은 각 후보를 검토한 뒤 대장에 병합한다.
3. `review`에 두 대장을 주면 변경 예고를 확인한다. 파일을 생략하면 이력과 현재 대장의 일치를 검사하고 출처별 마지막 검토 완료 판을 기준으로 미검토 변경을 찾는다. `documents`에서 전체 상태와 기한을, `tasks`에서 조항별 자동 검사 fixture, 수동 절차, 담당·증빙을 확인한다. `summary`의 규칙 개수는 중복 ID를 제외한다. 미매핑 조항은 사람이 검토하며 판정 규칙을 자동 생성하지 않는다.
4. `path`는 바뀐 조항에서 규칙의 근거까지 이르는 대표 최단 인용 경로다. 두 판의 연결을 각각 탐색한다. `brokenReferences`는 없는 문서나 기존에 명시했다가 목록에서 빠진 조항을 가리킨다. 이력 모드에서는 과거 전체 기록을 확인한다. 변경 목록은 원문 전체 목차가 아니므로 처음부터 목록에 없는 조항은 삭제로 추정하지 않는다.
5. 검토가 끝나면 확인한 정보만 `standards.json`에 반영하고 아래 이력을 기록한다. `review`는 차단 사유가 없으면 0, 미승인·기한 경과 등 상태 경고(시행 예정 단독 제외), 문서 누락 또는 인용 단절이 있으면 1, 입력·이력 오류는 2를 반환한다. 위 예제는 승인 대기로 1이 예상된다. 검토 과정에서 실제 검사 판정과 기준선은 바뀌지 않는다.

PR과 main CI는 `review.json`을 14일 보관하고 미승인 상태도 보고할 수 있게 한다. 평일 정기 검증과 배포 작업은 검토를 통과해야 성공한다. 배포 차단 시에도 검토 목록을 확인할 수 있다.

## 변경과 승인 이력

`standards.json`을 검토한 뒤 아래 명령으로 기록한다. 예시의 기록일과 사유는 실제 검토 내용으로 바꾼다.

```powershell
pnpm standards:record -- --as-of 2026-12-30 --reason '개정 공지 반입 및 영향 검토'
pnpm --silent standards:history
pnpm --silent standards:status -- --as-of 2026-12-30
```

- `record`는 변경된 대장을 정규화해 `standards/history/000001.json`부터 순서대로 추가한다. 같은 내용의 중복 기록과 날짜 역행을 막는다. 이전 기록 해시를 연결하고 Git 기준 커밋과 대조한다. 잘못된 기록은 대장을 바로잡아 새 이력으로 정정한다.
- `approved` 및 `no-impact`에는 원문 SHA-256, 검토자 역할, 검토 사유, 마지막 확인일과 다음 확인일이 필요하다. 확인에 실패한 건은 `pending`으로 기록한다. 이력은 담당자가 제공한 판단의 추적용이다. 실제 승인 권한은 사업 측에서 확인한다.
- `history`는 이력 순번·연결 해시와 현재 대장의 일치를 확인하고 변경된 문서, 검토 상태와 조항별 규칙 영향을 출력한다. 영향 목록은 실행 시점 카탈로그로 계산한다.
- GitHub Actions의 Standards 작업은 평일 한국 시각 09시 15분에 예약되고 수동 실행도 가능하다. 저장소 대장만 읽으며 상태와 이력, 검토 목록을 30일 보관한다. 미확인·기한 경과 등으로 실패하면 담당자가 원문을 확인하고 기록을 추가한다.

## 검사와 기준선 전환

```powershell
pnpm build
pnpm exec node dist/cli/bin.js check ./frontend --format 'md,json,sarif'
pnpm exec node dist/cli/bin.js check ./frontend --url http://127.0.0.1:5173 --format 'md,json,sarif' --update-baseline
```

1. 대상의 `krds.config.json`을 읽는다. 화면을 검사할 때는 앱의 기본 경로까지 지정한다. 서버가 `/`에서 `/portal/`로 이동하고 모든 화면이 그 아래에 있으면 `--url http://localhost:5173/portal`을 사용한다. 설정의 `/search`는 `/portal/search`로 열리므로 설정에 접두사를 중복해서 적지 않는다. 파일을 찾지 못한 정적 검사와 빈 CSS 목록은 검사 안 함이다. 화면이 설정된 경우 해당 규칙이 모두 제외되지 않았다면 기준선 생성에 `--url`이 필요하다.
2. v1은 기존 식별자와 새 식별자를 구분한다. 사라진 ID는 과거 범위를 확인할 수 없어 미비교로 유지한다. v2는 같은 대상·규칙·판정 개정번호·엔진 판·범위일 때만 해소를 집계한다. 보통 화면은 경로와 폭별, 시나리오는 설정 단위로 비교한다.
3. 보고서의 `trace`에 카탈로그 판·해시와 검사 범위를 기록한다. `baseline.skipped`는 비교하지 못한 이전 범위, `uncompared`는 그 식별자, `needsReview`는 재검토할 현재 범위다. 비교 불가 위반은 `isNew: null`로 남는다. SARIF의 실행 정보는 `runs[0].properties`에 있다.
4. 기본 정책에서 기준선이 없으면 전체 위반, 있으면 새 위반이나 재검토 범위에 남은 위반이 있을 때 검사 종료 코드가 1이다. 수동 검토와 미실행은 별도로 확인한다. 기준선 생성 성공은 0이다.
5. `--update-baseline`은 최초에만 설정 경로에 직접 쓴다. 기존 파일이 있으면 비교 결과와 함께 `<기존 경로>.candidate`를 생성한다. 기존 후보가 있으면 종료 코드 2로 중단한다. 승인 전에는 후보를 기존 기준선으로 바꾸지 않는다. 승인 시 이전 패키지·설정·기준선을 함께 백업하고 후보를 설정 경로로 교체한다. 복구 시 세 파일을 같은 판으로 되돌린다.

## 사업별 적용 범위

`krds.config.json`에 다음과 같이 `policy`를 추가한다. 전체 예제는 `fixtures/projects/public`과 `fixtures/projects/internal`에 있다. 사업명이 같은 다른 시스템이 증빙을 공유하지 않도록 `name`에 고유한 사업 식별자를 쓴다.

```json
{
  "policy": {
    "catalogVersion": "2.1.1",
    "asOf": "2026-12-29",
    "agency": "public-institution",
    "audience": "internal",
    "style": "extended",
    "features": { "search": false, "login": true, "application": false, "zoom": false },
    "gate": "required-new",
    "exceptions": [
      {
        "ruleId": "krds/motion-reduce",
        "reason": "별도 검수 일정으로 이관",
        "evidenceRef": "SCOPE-07",
        "reviewBy": "2027-03-31"
      }
    ]
  }
}
```

- 설치된 카탈로그와 `catalogVersion`이 같아야 한다. 기준일 `asOf`는 실행자가 명시하고 갱신한다. 기관은 `central`, `local`, `public-institution`, 공개 범위는 `public`, `internal`, 스타일은 `standard`, `extended`를 지원한다. 기관·스타일은 검수 맥락과 증빙 키에 사용한다. 기관별 법적 의무는 별도 검토한다.
- 기능에 `false`를 쓰면 해당 기능 전용 자동·수동 규칙을 함께 제외한다. 생략하거나 `null`로 쓰면 적용 검토가 남는다. 검색 미제공 시에도 편의성 4-1-1에서 미제공 사유를 확인한다. 화면 검사에서 검색이 활성화되면 검색 셀렉터와 활성 시나리오가 필요하다. 내부망에서 배너 선택자를 생략하면 배너 적용을 보류한다.
- 정책이 없으면 기존 설정을 사용한다. 정책과 기존 `notApplicable` 목록을 동시에 사용하지 않는다. 적용 중인 필수 항목의 예외나 만료된 예외는 검토 대기다. 검토 기한 당일까지 유효하다. 보류된 범위나 측정이 있으면 기준선을 저장할 수 없다.
- `check`의 `required-new`는 신규 필수 위반만 차단한다. 기준선이 없으면 모든 필수 위반이 대상이다. `all-new`는 권장과 비교 불가 위반도 차단한다. 두 정책 모두 보류·수동·미실행을 별도 출력하므로 CI에서는 아래 검증도 함께 실행한다.

## 증빙 검증

```powershell
pnpm exec node dist/cli/bin.js verify-evidence ./frontend --url http://127.0.0.1:5173 --format 'md,json,sarif' --out ./frontend/reports/evidence
```

정책이 필수다. `--update-baseline`과 함께 사용하지 않는다. 첫 실행은 대상 폴더에 증빙 파일이 없어도 검수표와 재검수 목록을 만든다. 담당자는 `trace.verification.rows`의 `ruleId`와 `reviewKey`를 해당 검토 기록에 붙이고 대상 폴더의 `krds-evidence.json`에 배열로 저장한다. 한 규칙에서 여러 화면을 확인할 때는 과업과 증빙 묶음의 식별자를 사용한다.

```json
[
  {
    "ruleId": "krds/kwcag-6-4-2",
    "reviewKey": "이 자리에 해당 보고서의 검토 키를 복사",
    "requirementId": "RFP-12",
    "taskId": "SCREEN-03",
    "evidenceRef": "TEST-17",
    "reviewer": "접근성 검토자",
    "reviewedOn": "2026-12-20",
    "reviewBy": "2027-03-31",
    "result": "pass",
    "reason": "탭 제목과 본문 제목을 화면 전환 전후로 대조함"
  }
]
```

- 모든 필드가 필수다. 결과는 `pass`, `fail`, `not-applicable` 중 하나다. 해당 없음에도 판단 근거를 쓴다. 증빙과 보고서는 사업 측에서 보관한다. 개인 이름·계정·내부 URL 대신 역할과 참조 ID를 쓴다. 도구는 참조 자료를 열거나 서명·승인 권한·진위를 확인하지 않는다.
- 검토 키는 대상과 사업 맥락, 해당 규칙과 연결된 자동 판정의 개정번호·조항 판·검사 범위·보류 내역, 통합시험의 화면 목록 등을 사용한다. 기준일 자체나 무관한 규칙 개정은 키를 바꾸지 않는다. 소스 변경분의 재검토와 승인 절차는 사업 측에서 관리한다.
- 검증 완료는 0, 미실행·적용 미확정·필수 위반·필수 기준선 재검토·증빙 누락·검토 키 불일치·미래 검토일·만료·수동 미준수는 1이다. 형식·구성·실행 오류는 2다. 자동 위반은 증빙으로 해제할 수 없다. `standards:status`는 따로 실행한다.

## 조항별 검수표와 측정 한계

총 120개 규칙 중 35개는 자동 검사이고 85개는 수동 검토다. [KWCAG 표준 열람본](https://www.webwatch.or.kr/static/homepage/attach/sa/korea_contents_law2.2.pdf)의 33개 조항에 수동 절차와 증빙을 연결했다. 1차 자동 검사는 이미지 대체 이름·본문 건너뛰기·문서 제목·기본 언어·입력 이름의 일부를 확인한다. 종전 `krds/axe-aria`에서 개별 axe 검사를 분리했다. `trace.rules[].notes`에서 보류와 대상 없음을 구분한다. 보류와 위반은 함께 남을 수 있다. 초점 표시와 실제 동작 감소는 사람이 확인한다. 새 화면 규칙은 입력 연결, 모달과 키보드, 강제 색상, 글자 확대, 문서 구조와 상태 알림을 검사한다.

행정안전부 [품질관리 가이드 공지](https://www.mois.go.kr/frt/bbs/type013/commonSelectBoardArticle.do?bbsId=BBSMSTR_000000000006&nttId=118639)와 같은 제목·기준일의 [공개 열람본 90~92쪽](https://www.websoul.co.kr/images/consulting/integrated-quality/%EC%A0%84%EC%9E%90%EC%A0%95%EB%B6%80%20%EC%9B%B9%EC%82%AC%EC%9D%B4%ED%8A%B8%20%ED%92%88%EC%A7%88%EA%B4%80%EB%A6%AC%20%EA%B0%80%EC%9D%B4%EB%93%9C%2820250630%EA%B8%B0%EC%A4%80%29.pdf#page=90)을 토대로 편의성 항목 43개의 번호와 내용을 대조했다. 공식 첨부와 열람본의 파일 동일성은 확인 전이다. 조항별 검수표에서 조건, 부분 자동 대응과 자동 미구현, 담당, 추가 확인 사항을 본다. 공공 SI의 발주·설계·통합시험·검수·운영 기록은 사업별 계약과 적용 판에 따라 검토한다. 개발 단계는 자동 검사 결과를 참조한다. 이 보고서는 인증 또는 법적 적합성 판단을 제공하지 않는다.

화면 검사는 `--url`과 같은 프로토콜·호스트·포트의 HTTP 요청 및 대응 WebSocket만 허용하고 서비스 워커를 차단한다. 외부 자원이나 이동이 차단되면 미완료 오류로 중단한다. 문서 리다이렉트를 피하도록 최종 화면 경로를 설정한다. 요청 방식을 바꾸는 리다이렉트와 스트리밍 응답에 제약이 있으므로 격리된 시험 환경에서 로컬 자원과 고정 데이터를 사용하고 네트워크 정책도 별도로 제한한다.

## 폐쇄망 검증

`pnpm verify:release`로 패키지 파일 목록과 명세를 대조하고 임시 폴더에서 운영 의존성만 오프라인 설치한다. 합성 앱으로 CLI를 반복 실행해 기준선과 세 보고서를 비교한다. 성공하면 `reports/release/0.6.0/`에 tgz, lockfile, 명세, 대장, 이력과 변경 예제, 마지막 기록일 기준 검토 목록(`review-at-record.json`), 운영 문서, `SHA256SUMS`를 생성한다. 기존과 같은 버전은 산출물이 갱신된다.

GitHub Actions의 Verify release 작업은 `v*` 태그 또는 수동 실행 시 동작한다. 기준 검토가 완료돼야 배포 파일을 업로드한다. 현재 대장의 승인 대기 상태에서는 이 단계가 차단된다. 패키지 레지스트리 게시 단계는 없다.

`pnpm build` 후 `pnpm pack --pack-destination <배포폴더>`로 만든 tgz와 같은 커밋의 `pnpm-lock.yaml`을 함께 옮긴다. 동일한 pnpm 저장소 캐시와 화면용 Chromium은 별도로 준비한다. tgz 단독 설치는 간접 의존성의 판을 다르게 해석할 수 있다.

다음 명령은 배포 폴더에서 별도의 빈 검증 폴더를 사용한다. 설치된 CLI를 직접 실행하므로 TypeScript 컴파일이 필요 없다.

```powershell
New-Item -ItemType Directory -Path ./verify
tar -xf ./krds-audit-0.6.0.tgz -C ./verify
Copy-Item -LiteralPath ./pnpm-lock.yaml -Destination ./verify/package
Set-Location ./verify/package
pnpm install --offline --prod --frozen-lockfile --ignore-scripts
pnpm --config.verify-deps-before-run=false exec node dist/cli/bin.js --version
pnpm --config.verify-deps-before-run=false exec node dist/standards/cli.js status --as-of 2026-12-29
```

프로젝트 의존성으로 설치하면 `pnpm exec krds-audit`과 `pnpm exec krds-standards`도 사용할 수 있다. 외부 대장을 사용할 때는 승인한 파일 경로를 명시한다.
