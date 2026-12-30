import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { MANIFEST } from '../catalog/manifest.js'
import { makeTarget } from '../test/temp-target.js'
import { parseRecords } from './records.js'
import { intake } from './intake.js'
import { diff } from './diff.js'
import { recordHistory } from './history.js'
import { pendingReview, review } from './review.js'

const row = {
  sourceId: 'kwcag',
  edition: 'next',
  noticeUrl: 'https://example.invalid',
  state: 'pending',
}
const hash = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
const date = '2026-12-30'
const parse = (...items: unknown[]) => parseRecords(JSON.stringify(items))
const approved = MANIFEST.documents.map((d) => ({
  ...row,
  sourceId: d.sourceId,
  edition: d.edition,
  state: 'approved',
  attachmentSha256: hash,
  checkedOn: date,
  checkDue: date,
  reviewerRole: '검토자',
  reviewReason: '확인',
}))

it('로컬 원문을 대조하고 기존 승인 판만 유지한 후보를 별도 생성한다', async () => {
  const t = makeTarget({ doc: 'abc', empty: '' })
  const doc = join(t.root, 'doc')
  const out = join(t.root, 'candidate.json')
  const old = parse(...approved)
  const input = parse({
    ...row,
    attachmentSha256: hash,
    approvedEdition: 'fake',
    reviewerRole: 'old',
    checkedOn: date,
  })
  try {
    await expect(intake(old, [], doc, out)).rejects.toThrow('한 건')
    await expect(intake(old, [old[0]!], doc, out)).rejects.toThrow('pending')
    await expect(intake(old, input, t.root, out)).rejects.toThrow('일반 파일')
    await expect(intake(old, input, join(t.root, 'empty'), out)).rejects.toThrow('빈 원문')
    await expect(
      intake(old, parse({ ...row, attachmentSha256: '0'.repeat(64) }), doc, out),
    ).rejects.toThrow('불일치')
    expect(existsSync(out)).toBe(false)
    expect(await intake(old, input, doc, out)).toMatchObject({
      bytes: 3,
      attachmentSha256: hash,
      compared: true,
    })
    const next = parseRecords(readFileSync(out, 'utf8'))
    expect(next.find((r) => r.sourceId === row.sourceId)).toMatchObject({
      state: 'pending',
      approvedEdition: old.find((r) => r.sourceId === row.sourceId)!.edition,
      reviewerRole: null,
      checkedOn: null,
    })
    expect(next.filter((r) => r.sourceId !== row.sourceId)).toEqual(
      old.filter((r) => r.sourceId !== row.sourceId),
    )
    await expect(intake(old, input, doc, out)).rejects.toThrow('EEXIST')
    expect(await intake([], parse(row), doc, join(t.root, 'new.json'))).toMatchObject({
      attachmentSha256: hash,
      compared: false,
    })
  } finally {
    t.remove()
  }
})

it('구판과 신판을 가로질러 존재하지 않는 인용 경로를 만들지 않는다', () => {
  const ref = { sourceId: 'annex', clause: 'A' }
  const mid = { sourceId: 'middle', clause: 'B' }
  const doc = { ...row, changes: [{ clause: '6.4.2', references: [mid] }] }
  const middle = { ...row, sourceId: mid.sourceId, changes: [{ clause: 'B', references: [ref] }] }
  const appendix = { ...row, sourceId: ref.sourceId, changes: [{ clause: 'A' }] }
  const old = parse(doc, { ...middle, changes: [] })
  const now = parse(row, middle, appendix)
  expect(diff(old, now).documents[0]!.changes[0]!.unmapped).toBe(true)
  const next = parse(doc, middle, appendix)
  const result = review([], next, date)
  expect(result.tasks[0]!.clauses[0]!.rules[0]!.path).toEqual([
    ref,
    mid,
    { sourceId: row.sourceId, clause: '6.4.2' },
  ])
  expect(result.summary).toMatchObject({ automatic: 1, manual: 1 })
  expect(result.tasks[0]!.clauses[0]!.rules[1]).toMatchObject({
    engine: 'manual',
    fixture: null,
    review: expect.any(String),
  })
  expect(review([], next.reverse(), date)).toEqual(result)
  expect(
    diff(next, parse(doc, middle, { ...appendix, changes: [] })).brokenReferences[0]?.reason,
  ).toBe('removed-clause')
})

it('검토 완료, 미매핑, 끊긴 인용과 삭제를 구분한다', () => {
  const ok = parse(...approved)
  expect(review(ok, ok, date).ready).toBe(true)
  const changed = parse(
    ...approved.map((d, i) =>
      i
        ? d
        : {
            ...d,
            changes: [{ clause: 'extra', references: [{ sourceId: 'missing', clause: 'X' }] }],
          },
    ),
  )
  expect(review(ok, changed, date)).toMatchObject({
    ready: false,
    blockers: [],
    summary: { unmapped: 1 },
    brokenReferences: [{ reason: 'missing-source' }],
  })
  expect(
    review(changed, ok, date).tasks[0]!.clauses.find((c) => c.clause === 'extra')?.removed,
  ).toBe(true)
  expect(review(ok, ok.slice(1), date).removed).toEqual([ok[0]!.sourceId])
  expect(review(ok, ok, '2026-12-31').ready).toBe(false)
})

it('다른 문서 변경 뒤에도 검토 전 후보를 마지막 승인 판과 비교한다', () => {
  const t = makeTarget({})
  const save = (data: unknown[]) => {
    writeFileSync(join(t.root, 'standards.json'), JSON.stringify(data))
    recordHistory(t.root, date, '변경')
  }
  try {
    save(approved)
    const candidate = approved.map((d) => (d.sourceId === row.sourceId ? row : d))
    save(candidate)
    save([...candidate, { ...row, sourceId: 'other' }])
    const result = pendingReview(t.root, date)
    expect(result.tasks.map((t) => t.sourceId)).toEqual(['kwcag', 'other'])
    expect(result.tasks[0]!.previousEdition).toBe(
      approved.find((d) => d.sourceId === row.sourceId)!.edition,
    )
    expect(result.ready).toBe(false)
  } finally {
    t.remove()
  }
})
it('검토를 완료했어도 과거에 기록한 조항의 인용이 끊기면 배포를 막는다', () => {
  const t = makeTarget({})
  const ref = { sourceId: approved[0]!.sourceId, clause: 'A' }
  const save = (include: boolean) => {
    const records = approved.map((d, i) => {
      if (i === 0 && include) return { ...d, changes: [{ clause: 'A' }] }
      if (i === 1) return { ...d, changes: [{ clause: 'B', references: [ref] }] }
      return d
    })
    writeFileSync(join(t.root, 'standards.json'), JSON.stringify(records))
    recordHistory(t.root, date, '인용 확인')
  }
  try {
    save(true)
    expect(pendingReview(t.root, date).ready).toBe(true)
    save(false)
    expect(pendingReview(t.root, date)).toMatchObject({
      ready: false,
      brokenReferences: [{ reason: 'removed-clause' }],
    })
  } finally {
    t.remove()
  }
})
