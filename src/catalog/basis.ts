import type { Basis, SourceDocument } from './types.js'

const KRDS = 'https://www.krds.go.kr/html/site'
const WCAG = 'https://www.w3.org/WAI/WCAG22/Understanding'

export const DOCUMENTS = [
  {
    doc: 'KRDS',
    sourceId: 'krds-uiux-guide',
    edition: '2025.08',
    publisher: '행정안전부',
    noticeUrl: KRDS + '/community/community_01_01.html?nttId=9',
    announcedOn: '2025-09-08',
    effectiveFrom: null,
    effectiveUntil: null,
    note: '참조 판이다. 웹 본문과 PDF의 일치 및 사업 적용일은 별도 확인한다.',
  },
  {
    doc: 'WCAG',
    sourceId: 'wcag',
    edition: '2.2',
    publisher: 'W3C',
    noticeUrl: 'https://www.w3.org/TR/WCAG22/',
    announcedOn: null,
    effectiveFrom: null,
    effectiveUntil: null,
    note: '성공 기준 버전만 고정한다. 설명 자료 갱신일과 국내 적용일은 미확정이다.',
  },
  {
    doc: 'KWCAG',
    sourceId: 'kwcag',
    edition: 'KS X OT0003:2022',
    publisher: '방송통신표준심의회',
    noticeUrl: 'https://www.webwatch.or.kr/static/homepage/attach/sa/korea_contents_law2.2.pdf',
    note: '국가표준 열람본의 5~8장 기준이다. 인증 심사는 별도다.',
    announcedOn: null,
    effectiveFrom: null,
    effectiveUntil: null,
  },
  {
    doc: 'MOIS',
    sourceId: 'mois-usability',
    edition: '2025.06.30',
    publisher: '행정안전부',
    noticeUrl:
      'https://www.mois.go.kr/frt/bbs/type013/commonSelectBoardArticle.do?bbsId=BBSMSTR_000000000006&nttId=118639',
    note: '품질관리 가이드 90~92쪽과 세부 기준을 참조한다. 사업별 예외는 검토한다.',
    announcedOn: '2025-07-01',
    effectiveFrom: null,
    effectiveUntil: null,
  },
  {
    doc: 'SI',
    sourceId: 'mois-systems',
    edition: '2025-1',
    publisher: '행정안전부',
    noticeUrl: 'https://www.law.go.kr/admRulInfoP.do?admRulSeq=2100000252582',
    note: '사업 지침과 계약의 적용 범위를 확인한다.',
    announcedOn: null,
    effectiveFrom: '2025-01-02',
    effectiveUntil: null,
  },
  {
    doc: 'SI',
    sourceId: 'mois-quality',
    edition: '2025-46',
    publisher: '행정안전부',
    noticeUrl: 'https://www.law.go.kr/admRulInfoP.do?admRulSeq=2100000260906',
    note: '기관별 적용 대상과 별도 검수 조건을 확인한다.',
    announcedOn: null,
    effectiveFrom: '2025-06-25',
    effectiveUntil: null,
  },
] as const satisfies readonly SourceDocument[]

const [krdsGuide, wcagGuide] = DOCUMENTS
const reference = (document: SourceDocument, clause: string) => ({
  sourceId: document.sourceId,
  edition: document.edition,
  clause,
  role: 'reference' as const,
})

export const KRDS_COLOR: Basis = {
  ...reference(krdsGuide, 'style.color'),
  doc: 'KRDS',
  ref: '스타일 — 색상',
  url: `${KRDS}/style/style_02.html`,
}
export const KRDS_TYPOGRAPHY: Basis = {
  ...reference(krdsGuide, 'style.typography'),
  doc: 'KRDS',
  ref: '스타일 — 타이포그래피',
  url: `${KRDS}/style/style_03.html`,
}
export const KRDS_BUTTON: Basis = {
  ...reference(krdsGuide, 'component.button'),
  doc: 'KRDS',
  ref: '컴포넌트 — 버튼',
  url: `${KRDS}/component/component_05_02.html`,
}
export const KRDS_PRINCIPLES: Basis = {
  ...reference(krdsGuide, 'principle.trust'),
  doc: 'KRDS',
  ref: '디자인 원칙 7 — 신뢰할 수 있는 서비스',
  url: `${KRDS}/utility/utility_02.html`,
}
export const KRDS_INCLUSION: Basis = {
  ...reference(krdsGuide, 'inclusion'),
  doc: 'KRDS',
  ref: '디지털 포용',
  url: `${KRDS}/utility/utility_04.html`,
}
export const KRDS_SEARCH: Basis = {
  ...reference(krdsGuide, 'service.search'),
  doc: 'KRDS',
  ref: '서비스 패턴 — 검색',
  url: `${KRDS}/service/service_02_01.html`,
}

const wcag = (ref: string, slug: string): Basis => ({
  ...reference(wcagGuide, ref.split(' ')[0] ?? ''),
  doc: 'WCAG',
  ref,
  url: `${WCAG}/${slug}.html`,
})

export const WCAG_CONTRAST = wcag('1.4.3 Contrast (Minimum)', 'contrast-minimum')
export const WCAG_RESIZE_TEXT = wcag('1.4.4 Resize Text', 'resize-text')
export const WCAG_NON_TEXT_CONTRAST = wcag('1.4.11 Non-text Contrast', 'non-text-contrast')
export const WCAG_BYPASS = wcag('2.4.1 Bypass Blocks', 'bypass-blocks')
export const WCAG_LINK_PURPOSE = wcag('2.4.4 Link Purpose (In Context)', 'link-purpose-in-context')
export const WCAG_FOCUS_VISIBLE = wcag('2.4.7 Focus Visible', 'focus-visible')
export const WCAG_ANIMATION = wcag(
  '2.3.3 Animation from Interactions',
  'animation-from-interactions',
)
export const WCAG_TARGET_MIN = wcag('2.5.8 Target Size (Minimum)', 'target-size-minimum')
export const WCAG_ON_INPUT = wcag('3.2.2 On Input', 'on-input')
export const WCAG_LABELS = wcag('3.3.2 Labels or Instructions', 'labels-or-instructions')
export const WCAG_NAME_ROLE = wcag('4.1.2 Name, Role, Value', 'name-role-value')

function clause(document: SourceDocument, code: string): Basis {
  return { ...reference(document, code), doc: document.doc, ref: code, url: document.noticeUrl }
}
const ksCodes = [
  '5.1.1',
  '5.2.1',
  '5.3.1',
  '5.3.2',
  '5.3.3',
  '5.4.1',
  '5.4.2',
  '5.4.3',
  '5.4.4',
  '6.1.1',
  '6.1.2',
  '6.1.3',
  '6.1.4',
  '6.2.1',
  '6.2.2',
  '6.3.1',
  '6.4.1',
  '6.4.2',
  '6.4.3',
  '6.4.4',
  '6.5.1',
  '6.5.2',
  '6.5.3',
  '6.5.4',
  '7.1.1',
  '7.2.1',
  '7.2.2',
  '7.3.1',
  '7.3.2',
  '7.3.3',
  '7.3.4',
  '8.1.1',
  '8.2.1',
] as const
const qualityCodes = [
  '1-1-1',
  '1-2-1',
  '1-2-2',
  '1-3-1',
  '1-3-2',
  '2-1-1',
  '2-1-2',
  '2-2-1',
  '2-2-2',
  '2-3-1',
  '3-1-1',
  '4-1-1',
  '4-2-1',
  '4-3-1',
  '4-3-2',
  '4-3-3',
  '4-4-1',
  '4-4-2',
  '4-5-1',
  '4-5-2',
  '4-6-1',
  '4-7-1',
  '4-8-1',
  '5-1-1',
  '5-2-1',
  '5-3-1',
  '5-3-2',
  '5-3-3',
  '5-3-4',
  '5-4-1',
  '6-1-1',
  '6-2-1',
  '6-2-2',
  '6-2-3',
  '6-3-1',
  '6-4-1',
  '6-4-2',
  '6-4-3',
  '6-4-4',
  '6-5-1',
  '6-6-1',
  '6-7-1',
  '6-7-2',
] as const
export const ks = (code: (typeof ksCodes)[number]) => clause(DOCUMENTS[2], code)
export const quality = (code: (typeof qualityCodes)[number]) => clause(DOCUMENTS[3], code)
export const SI_PLAN = clause(DOCUMENTS[4], '제7조')
export const SI_BROWSER = clause(DOCUMENTS[4], '제7조의2')
export const SI_QUALITY = clause(DOCUMENTS[5], '제4조')
export const CLAUSES = [
  ...ksCodes.map(ks),
  ...qualityCodes.map(quality),
  SI_PLAN,
  SI_BROWSER,
  SI_QUALITY,
  KRDS_COLOR,
  KRDS_TYPOGRAPHY,
  KRDS_BUTTON,
  KRDS_PRINCIPLES,
  KRDS_INCLUSION,
  KRDS_SEARCH,
  WCAG_CONTRAST,
  WCAG_RESIZE_TEXT,
  WCAG_NON_TEXT_CONTRAST,
  WCAG_BYPASS,
  WCAG_LINK_PURPOSE,
  WCAG_FOCUS_VISIBLE,
  WCAG_ANIMATION,
  WCAG_TARGET_MIN,
  WCAG_ON_INPUT,
  WCAG_LABELS,
  WCAG_NAME_ROLE,
] as const
