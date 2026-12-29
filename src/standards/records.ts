import { compareText } from '../engines/compare.js'
import { isDate } from './date.js'

export type Reference = { sourceId: string; clause: string }
export type Change = {
  clause: string
  page: number | null
  sha256: string | null
  references: Reference[]
}

export type RecordEntry = {
  sourceId: string
  edition: string
  noticeUrl: string
  announcedOn: string | null
  documentAsOf: string | null
  effectiveFrom: string | null
  attachmentSha256: string | null
  state: 'pending' | 'approved' | 'no-impact'
  approvedEdition: string | null
  checkedOn: string | null
  checkDue: string | null
  failure: string | null
  reviewReason: string | null
  reviewerRole: string | null
  changes: Change[]
}

function object(raw: unknown, keys: string[]): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('기록은 객체여야 한다')
  for (const key of Object.keys(raw)) if (!keys.includes(key)) throw new Error('모르는 키: ' + key)
  return raw as Record<string, unknown>
}

function name(value: unknown, key: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error('문자열 필요: ' + key)
  return value.trim()
}

function date(value: unknown): string | null {
  if (value == null) return null
  if (!isDate(value)) throw new Error('날짜 오류: ' + value)
  return value
}

function hash(value: unknown) {
  if (value == null) return null
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) throw new Error('SHA-256 오류')
  return value
}

function rows(value: unknown): unknown[] {
  if (value == null) return []
  if (!Array.isArray(value)) throw new Error('배열 필요')
  return value
}

function sorted<T>(items: T[], key: (item: T) => string) {
  if (new Set(items.map(key)).size !== items.length) throw new Error('중복 키')
  return items.sort((a, b) => compareText(key(a), key(b)))
}

export const refKey = (r: Reference) => JSON.stringify([r.sourceId, r.clause])

function clauseRow(raw: unknown): Change {
  const row = object(raw, ['clause', 'page', 'sha256', 'references'])
  const page = row.page ?? null
  if (page !== null && (typeof page !== 'number' || !Number.isSafeInteger(page) || page < 1))
    throw new Error('페이지 오류')
  const references = rows(row.references).map((v) => {
    const r = object(v, ['sourceId', 'clause'])
    return { sourceId: name(r.sourceId, 'sourceId'), clause: name(r.clause, 'clause') }
  })
  return {
    clause: name(row.clause, 'clause'),
    page,
    sha256: hash(row.sha256),
    references: sorted(references, refKey),
  }
}

function parseEntry(raw: unknown): RecordEntry {
  const row = object(raw, [
    'sourceId',
    'edition',
    'noticeUrl',
    'announcedOn',
    'documentAsOf',
    'effectiveFrom',
    'attachmentSha256',
    'state',
    'approvedEdition',
    'checkedOn',
    'checkDue',
    'failure',
    'reviewReason',
    'reviewerRole',
    'changes',
  ])
  const noticeUrl = name(row.noticeUrl, 'noticeUrl')
  const checkedOn = date(row.checkedOn)
  const checkDue = date(row.checkDue)
  if (checkedOn && checkDue && checkedOn > checkDue)
    throw new Error('다음 확인일이 마지막 확인일보다 이르다')
  if (new URL(noticeUrl).protocol !== 'https:') throw new Error('공지 URL은 HTTPS여야 한다')
  const state = row.state
  if (state !== 'pending' && state !== 'approved' && state !== 'no-impact')
    throw new Error('검토 상태 오류')
  const attachmentSha256 = hash(row.attachmentSha256)
  if (state !== 'pending' && !attachmentSha256)
    throw new Error('원문 해시 없이 검토를 완료할 수 없다')
  const edition = name(row.edition, 'edition')
  const approvedEdition =
    row.approvedEdition == null ? null : name(row.approvedEdition, 'approvedEdition')
  if (state === 'approved' && approvedEdition && edition !== approvedEdition)
    throw new Error('승인 판 불일치')
  return {
    sourceId: name(row.sourceId, 'sourceId'),
    edition,
    noticeUrl,
    state,
    attachmentSha256,
    approvedEdition: state === 'approved' ? edition : approvedEdition,
    announcedOn: date(row.announcedOn),
    documentAsOf: date(row.documentAsOf),
    effectiveFrom: date(row.effectiveFrom),
    checkedOn,
    checkDue,
    reviewReason: row.reviewReason == null ? null : name(row.reviewReason, 'reviewReason'),
    reviewerRole: row.reviewerRole == null ? null : name(row.reviewerRole, 'reviewerRole'),
    failure: row.failure == null ? null : name(row.failure, 'failure'),
    changes: sorted(rows(row.changes).map(clauseRow), (c) => c.clause),
  }
}

export function parseRecords(raw: string): RecordEntry[] {
  const data: unknown = JSON.parse(raw)
  return sorted((Array.isArray(data) ? data : [data]).map(parseEntry), (d) => d.sourceId)
}
