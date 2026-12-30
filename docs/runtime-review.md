# 화면 범위와 회귀 검토

CLI 0.6.0과 카탈로그 2.1.1을 사용한다. `pnpm build` 후 저장소 루트에서 실행한다. 보고서는 기본으로 현재 디렉터리의 `reports/krds`에 쓴다. 두 명령 모두 기본 형식은 Markdown이며 `--format 'md,json'`으로 함께 생성할 수 있다. 실행·입력 오류는 종료 코드 2다.

## 화면 범위

```powershell
pnpm exec node dist/cli/bin.js routes ./frontend --plan ./routes.json --as-of 2026-12-30 --format 'md,json' --out ./reports/scope
```

`--plan` 없이도 실행할 수 있다. 아래는 선택적 계획 파일 예시다.

```json
[
  { "path": "/login", "kind": "auth" },
  { "path": "/article/:id", "kind": "dynamic", "example": "/article/42" },
  { "path": "/print", "kind": "popup", "example": "/print?id=42" },
  { "path": "/old", "kind": "alias", "example": "/new" },
  { "path": "/archive", "kind": "exclude", "reason": "사업 범위 외", "reviewBy": "2027-01-15" }
]
```

- 설정의 sources와 exclude를 적용한 TS·TSX에서 JSX Route, 객체의 path 속성, switch 경로 문자열을 추출한다. 중첩 경로를 결합하며 쿼리와 해시는 경로 비교에서 제외한다. example은 쿼리를 포함한 등록값과 일치해야 한다. 인증과 별칭은 담당자가 지정한다. 로그인, 대상 코드 실행, 경로 방문은 하지 않는다.
- `krds-routes.json`과 `krds-routes.md`에서 선언 위치, 등록 경로, 누락, 중복, 팝업 불일치, 미해석 위치와 제외 기한을 확인한다. 제외에는 사유와 검토 기한, 명령의 기준일이 필요하다. 기한 당일까지 유효하다. 확인할 문제가 있거나 화면 목록이 비면 1이다.
- 일반 객체의 path도 후보가 될 수 있다. 파일 기반 라우팅이나 임의 코드로 조합한 경로는 자동 파악이 불완전하다. 등록 여부와 실제 실행 여부는 다르므로 검사 보고서의 실행 범위도 확인한다.

## 실제 화면 검사

외부 프록시가 없는 시험 환경에서만 `check --url`을 사용한다. 기존 `runtime.selectors.search` 문자열은 그대로 지원한다. 다음 속성을 기존 selectors에 병합한다.

```json
{
  "search": ["input[type=search]", "button[data-open-search]", "a[href='/search']"],
  "searchReady": "input[type=search]",
  "modalTrigger": "#open-help"
}
```

- 검색 후보는 순서대로 확인한다. 첫 번째로 보이는 활성 후보를 선택한다. searchReady를 생략하면 진입 요소만 검사한다. 지정하면 목적 요소가 아직 보이지 않을 때 후보를 클릭한다. 같은 탭에서 목적 요소가 보이길 기다리며 시간 초과는 검토로 남긴다. 이 설정에는 시험용 조회 동작만 등록한다.
- modalTrigger는 선택 사항이다. 지정한 요소가 보이면 초점을 주고 Enter로 실행한 뒤 열린 모달의 초기 초점, Tab 이탈, Escape 후 복귀를 확인한다. 모달이 없을 때 Tab 경로와 사용자 정의 컨트롤을 확인한다. 초점 테두리, 키 조합 등 전체 키보드 과업은 사람이 확인한다.
- 입력의 레이블과 활성 오류 참조를 DOM에서 검사한다. Markdown에서 JSX 레이블, DOM 참조, axe 접근 가능한 이름 결과를 함께 확인한다. 소스 위치를 DOM에 일대일로 추정하지 않는다.
- 강제 색상에서 기존 제어 요소가 사라지는지, 루트 글자 크기를 두 배로 설정한 뒤 텍스트 잘림이 새로 발생하는지 확인한다. 두 규칙은 권장 수준이다. 좁은 화면은 viewports에 포함한다. 브라우저 전체 확대와 다르며 대체 UI, 가로 스크롤 예외와 가림은 별도 검토한다.
- 제목 수준과 aria-live 속성값을 검사한다. 제목 단계와 본문 영역, 알림이 실제 보조기술에 전달되는지는 수동 검토한다. 검토 사유는 trace.rules[].notes에 남는다. 기존 수동 점검 항목은 유지한다.

## 보고서 비교

```powershell
pnpm exec node dist/cli/bin.js compare ./previous/krds-report.json ./current/krds-report.json --format 'md,json' --gate required-new --out ./reports/diff
```

- 스키마 3 JSON 두 개를 입력한다. `krds-compare.md`와 `krds-compare.json`은 신규, 해소, 지속, 미비교 위반과 미실행·수동 목록을 구분한다. 검사 대상, 단위, 규칙 개정, 실행 환경 또는 설정이 달라지거나 측정이 보류된 경우 이전 위반을 해소로 세지 않는다. 재검토 사유는 skipped와 needsReview에서 확인한다.
- 기본은 비교 결과만 저장한다. CI에서 `--gate required-new`는 비교 가능한 신규 필수 위반, `--gate all-new`는 모든 비교 가능한 신규 위반이 있으면 1을 반환한다. 미비교·미실행은 이 종료 코드에 포함되지 않는다. 검수 완료 여부는 별도의 verify-evidence로 확인한다.
- 같은 서버 주소·화면 설정·브라우저 판을 유지한다. 검사 전에 이전 결과를 별도 폴더에 보관한다. 실제 프로젝트 보고서와 증빙은 공개 저장소에 올리지 않는다.
