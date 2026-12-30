import { execFileSync } from 'node:child_process'
import { writeFileSync, readFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { makeTarget } from '../test/temp-target.js'
import { recordHistory, verifyHistory } from './history.js'
import { status } from './status.js'
import { parseRecords } from './records.js'

const row = {
  sourceId: 'wcag',
  edition: '2.2',
  noticeUrl: 'https://example.invalid/',
  state: 'pending',
}
const approved = {
  ...row,
  state: 'approved',
  attachmentSha256: 'a'.repeat(64),
  reviewReason: '대조 완료',
  reviewerRole: '검토자',
  checkedOn: '2026-12-10',
  checkDue: '2026-12-31',
}
it('대장 변경은 이력에 추가하고 기존 기록을 유지한다', () => {
  const entries = verifyHistory('.')
  expect(entries.length).toBeGreaterThan(0)
  const base = process.env.KRDS_RULE_BASE || 'HEAD'
  if (/^0{40}$/.test(base)) return
  if (base !== 'HEAD' && !/^[a-f0-9]{40}$/.test(base)) throw Error('기준 커밋 오류')
  const old = execFileSync(
    'git',
    ['ls-tree', '-r', '--name-only', base, '--', 'standards/history'],
    { encoding: 'utf8' },
  )
    .trim()
    .split('\n')
    .filter(Boolean)
  for (const file of old) {
    expect(readFileSync(file, 'utf8')).toBe(
      execFileSync('git', ['show', base + ':' + file], { encoding: 'utf8' }),
    )
  }
})
it('승인 이력의 역할·사유·날짜·중복과 파일 변조를 검증한다', () => {
  const t = makeTarget({ 'standards.json': JSON.stringify([row]) })
  const save = (value: unknown) =>
    writeFileSync(join(t.root, 'standards.json'), JSON.stringify([value]))
  try {
    const record = () => recordHistory(t.root, '2026-12-11', '검토')
    record()
    expect(() => record()).toThrow('변경이 없다')
    save({ ...approved, reviewerRole: null })
    expect(() => verifyHistory(t.root)).toThrow('불일치')
    expect(record).toThrow('검토 정보')
    save({ ...approved, checkDue: '2026-12-10' })
    expect(record).toThrow('기한')
    save(approved)
    expect(() => recordHistory(t.root, '2026-12-09', '승인')).toThrow('기록일')
    record()
    expect(verifyHistory(t.root)[1]?.changed[0]?.state).toBe('approved')
    const first = join(t.root, 'standards/history/000001.json')
    writeFileSync(first, readFileSync(first, 'utf8').replace('검토', '수정'))
    expect(() => verifyHistory(t.root)).toThrow('해시')
    renameSync(first, first + '.bak')
    expect(() => verifyHistory(t.root)).toThrow('순번')
  } finally {
    t.remove()
  }
})
it('영향 없음에도 검토 근거가 필요하다', () => {
  const input = parseRecords(
    JSON.stringify({ ...approved, state: 'no-impact', reviewReason: null }),
  )
  expect(status(input, '2026-12-11').documents.find((d) => d.sourceId === 'wcag')?.alerts).toEqual([
    'missing-review',
  ])
})
