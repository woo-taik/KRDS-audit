import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { digest } from '../catalog/manifest.js'
import { isDate } from './date.js'
import { parseRecords, type RecordEntry } from './records.js'
import { diff } from './diff.js'

type Revision = { date: string; reason: string; previous: string | null; records: RecordEntry[] }
const filename = (n: number) => String(n).padStart(6, '0') + '.json'
const directory = (root: string) => join(root, 'standards', 'history')
const ledger = (root: string) => parseRecords(readFileSync(join(root, 'standards.json'), 'utf8'))

function validate(entry: Revision, prior: Revision | null) {
  if (!isDate(entry.date) || (prior && entry.date < prior.date)) throw new Error('기록일 오류')
  if (typeof entry.reason !== 'string' || !entry.reason.trim()) throw new Error('변경 사유 필요')
  if (entry.previous !== (prior ? digest(prior) : null)) throw new Error('이전 기록 해시 불일치')
  if (!entry.records.length || digest(entry.records) === digest(prior?.records ?? []))
    throw new Error('기록할 변경이 없다')
  for (const row of entry.records) {
    if (row.checkedOn && row.checkedOn > entry.date) throw new Error(row.sourceId + ' 확인일 오류')
    if (row.state === 'pending') continue
    if (!row.reviewerRole || !row.reviewReason || !row.checkedOn || !row.checkDue || row.failure)
      throw new Error(row.sourceId + ' 검토 정보 누락 또는 확인 실패')
    const old = prior?.records.find((r) => r.sourceId === row.sourceId)
    if (row.checkDue < entry.date && digest(old ?? null) !== digest(row))
      throw new Error(row.sourceId + ' 검토 기한 경과')
  }
}

export function readHistory(root: string) {
  const dir = directory(root)
  const entries: Revision[] = []
  if (!existsSync(dir)) return entries
  for (const file of readdirSync(dir).sort()) {
    if (file !== filename(entries.length + 1)) throw new Error('이력 순번 오류 ' + file)
    const data = JSON.parse(readFileSync(join(dir, file), 'utf8'))
    const entry: Revision = {
      date: data.date,
      reason: data.reason,
      previous: data.previous,
      records: parseRecords(JSON.stringify(data.records)),
    }
    if (digest(entry) !== digest(data)) throw new Error('이력 형식 오류 ' + file)
    validate(entry, entries.at(-1) ?? null)
    entries.push(entry)
  }
  return entries
}

export function recordHistory(root: string, date: string, reason: string) {
  const entries = readHistory(root)
  const prior = entries.at(-1) ?? null
  const entry: Revision = {
    date,
    reason,
    previous: prior ? digest(prior) : null,
    records: ledger(root),
  }
  validate(entry, prior)
  const dir = directory(root)
  mkdirSync(dir, { recursive: true })
  const file = filename(entries.length + 1)
  writeFileSync(join(dir, file), JSON.stringify(entry, null, 2) + '\n', { flag: 'wx' })
  return { file, hash: digest(entry) }
}

export function verifiedEntries(root: string) {
  const entries = readHistory(root)
  const last = entries.at(-1)
  if (!last || digest(last.records) !== digest(ledger(root)))
    throw new Error('대장과 기록 불일치 — standards:record 필요')
  return entries
}

export function verifyHistory(root: string) {
  return verifiedEntries(root).map((entry, i, entries) => {
    const prior = entries[i - 1]?.records ?? []
    const changed = entry.records.filter(
      (row) => digest(row) !== digest(prior.find((r) => r.sourceId === row.sourceId) ?? null),
    )
    return {
      file: filename(i + 1),
      date: entry.date,
      reason: entry.reason,
      hash: digest(entry),
      changed,
      impact: diff(prior, entry.records),
    }
  })
}
