import { it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseRecords } from './records.js'
import { diff } from './diff.js'
import { status } from './status.js'
import { MANIFEST } from '../catalog/manifest.js'
const guide = {
  sourceId: 'krds-uiux-guide',
  edition: '2025.08',
  noticeUrl: 'https://example.invalid',
  state: 'pending',
  attachmentSha256: 'a'.repeat(64),
}
const parse = (...data: unknown[]) => parseRecords(JSON.stringify(data))
const rows = (item: unknown) => parse({ ...guide, changes: [item] })

it('KRDS 개정 세 곳은 배너에 자동 연결하지 않는다', () => {
  const before = parseRecords(readFileSync('fixtures/standards/previous.json', 'utf8'))
  const after = parseRecords(readFileSync('fixtures/standards/candidate.json', 'utf8'))
  const result = diff(before, after)
  expect(result.documents).toHaveLength(1)
  const changed = result.documents[0]!.changes
  expect(changed.map((r) => r.clause)).toEqual([
    'component.footer',
    'component.identifier',
    'service.login.method',
  ])
  expect(changed.every((c) => c.unmapped)).toBe(true)
  expect(diff(before.reverse(), after.reverse())).toEqual(result)
})
it('시행일 경계, 확인 실패와 승인 판 차이, 기한 초과를 구분한다', () => {
  const records = parse({
    ...guide,
    edition: 'next',
    effectiveFrom: '2027-04-01',
    approvedEdition: 'another',
    failure: '링크 단절',
    checkedOn: '2026-12-01',
    checkDue: '2026-12-02',
  })
  expect(
    status(records, '2027-03-31').documents.find((d) => d.sourceId === guide.sourceId)?.alerts,
  ).toEqual(['overdue', 'check-failed', 'pending', 'scheduled', 'edition-mismatch'])
  expect(
    status(records, '2027-04-01').documents.find((d) => d.sourceId === guide.sourceId)?.alerts,
  ).toContain('effective-unreviewed')
  expect(
    status(records, '2027-04-01').documents.find((d) => d.sourceId === 'wcag')?.alerts,
  ).toContain('no-record')
  expect(() => status(records, '2026-02-30')).toThrow()
})
it('개방성 완화는 미매핑으로 남기며 판정을 바꾸지 않는다', () => {
  const hash = MANIFEST.hash
  const result = diff(
    [],
    parse({ ...guide, sourceId: 'mois-quality', changes: [{ clause: 'openness.robots' }] }),
  )
  expect(result.documents[0]?.changes[0]?.unmapped).toBe(true)
  expect(MANIFEST.hash).toBe(hash)
})
it('같은 공지의 첨부 교체와 누락을 탐지한다', () => {
  const before = parse(guide)
  const after = parse({ ...guide, attachmentSha256: 'b'.repeat(64) })
  const report = diff(before, after).documents[0]!
  expect(report.reasons).toEqual(['attachmentSha256'])
  expect(report.documentWide).toBe(true)
  expect(report.changes.length).toBeGreaterThan(0)
  expect(diff(before, []).documents[0]?.reasons).toEqual(['missing'])
  expect(diff(before, before).documents).toEqual([])
  expect(diff(before, parse({ ...guide, failure: '접속 실패' })).issues).toHaveLength(1)
})
it('순환하는 별표를 따라 영향을 찾고 끊긴 출처를 경고한다', () => {
  const ref = { sourceId: 'appendix', clause: 'A' }
  const parents = rows({ clause: 'style.color', references: [ref] })
  expect(diff([], parents).brokenReferences).toHaveLength(1)
  const appendix = parse({
    ...guide,
    sourceId: ref.sourceId,
    changes: [{ clause: 'A', references: [{ sourceId: guide.sourceId, clause: 'style.color' }] }],
  })
  const affected = diff(parents, [...parents, ...appendix]).documents[0]!.changes[0]!
  expect(affected.rules).toContainEqual(
    expect.objectContaining({
      ruleId: 'krds/no-disabled-opacity',
      fixture: 'fixtures/static/no-disabled-opacity',
    }),
  )
})
it('조항 교체와 삭제를 놓치지 않는다', () => {
  const previous = rows({ clause: 'style.color' })
  const next = rows({ clause: 'style.typography' })
  expect(diff(previous, next).documents[0]?.missingClauses).toEqual(['style.color'])
})
it.each([
  { noticeUrl: 'http://x' },
  { checkedOn: '2025-02-29' },
  { state: 'approved', attachmentSha256: null },
  { attachmentSha256: 'bad' },
  { changes: [{ clause: 'x' }, { clause: 'x' }] },
  { typo: true },
])('잘못된 입력 거부 %j', (extra) => expect(() => parse({ ...guide, ...extra })).toThrow())
it('중복 문서 ID 거부', () => expect(() => parse(guide, guide)).toThrow())

it('오프라인 대장에는 제도 변경과 검토 전 상태가 포함된다', () => {
  const records = parseRecords(readFileSync('standards.json', 'utf8'))
  const result = status(records, '2026-12-29')
  expect(result.documents.find((d) => d.sourceId === 'digital-inclusion')?.alerts).toContain(
    'scheduled',
  )
  expect(result.documents.find((d) => d.sourceId === 'kwcag')?.installedEdition).toBe(
    'KS X OT0003:2022',
  )
})
it('승인한 판과 설치 판이 같고 확인 기한 안이면 경고가 없다', () => {
  const records = parse(
    ...MANIFEST.documents.map((d) => ({
      ...guide,
      sourceId: d.sourceId,
      edition: d.edition,
      state: 'approved',
      reviewerRole: '검토자',
      reviewReason: '원문 대조',
      checkedOn: '2026-10-01',
      checkDue: '2026-10-15',
    })),
  )
  expect(status(records, '2026-10-15').documents.every((d) => !d.alerts.length)).toBe(true)
})
it('조항별 해시로 실제 변경 조항을 좁힌다', () => {
  const color = { clause: 'style.color', sha256: 'a'.repeat(64) }
  const font = { clause: 'style.typography', sha256: 'b'.repeat(64) }
  const before = parse({ ...guide, changes: [color, font] })
  const after = parse({ ...guide, changes: [{ ...font, sha256: 'c'.repeat(64) }, color] })
  const changes = diff(before, after).documents[0]!.changes
  expect(changes.map((r) => r.clause)).toEqual([font.clause])
  expect(changes[0]!.rules.map((r) => r.ruleId)).toContain('krds/min-font-size')
})
it.each([
  ['kwcag', '6.4.2', 'krds/document-title', 'krds/kwcag-6-4-2'],
  ['mois-usability', '1-1-1', 'krds/gov-banner', 'krds/quality-1-1-1'],
])(
  '%s 변경은 연결된 자동 검사와 수동 검토에 함께 반영한다',
  (sourceId, clause, automated, manual) => {
    const next = parse({ ...guide, sourceId, changes: [{ clause }] })
    const result = diff([], next)
    expect(result.documents[0]?.changes[0]?.rules.map((r) => r.ruleId)).toEqual(
      [automated, manual].sort(),
    )
  },
)
