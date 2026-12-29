import { digest } from '../catalog/manifest.js'
import { ConfigError } from '../config/parse-config.js'
import type { Policy } from '../config/types.js'
import { isDate } from '../standards/date.js'
import type { Report, RuleTrace } from './types.js'

const fields = [
  'ruleId',
  'reviewKey',
  'requirementId',
  'taskId',
  'evidenceRef',
  'reviewer',
  'reviewedOn',
  'reviewBy',
  'result',
  'reason',
] as const
type Entry = Record<(typeof fields)[number], string>
type Issue = { ruleId: string; reason: string }
export type EvidenceCheck = {
  issues: Issue[]
  rows: { ruleId: string; reviewKey: string; record: Entry | null }[]
}

function invalid(reason: string): never {
  throw new ConfigError('krds-evidence.json', reason)
}

function entries(text: string | null, known: Set<string>) {
  const records = new Map<string, Entry>()
  if (text === null) return records
  let items: unknown
  try {
    items = JSON.parse(text)
  } catch {
    invalid('JSON 형식 오류')
  }
  if (!Array.isArray(items)) invalid('배열이 필요하다')
  for (const [i, item] of items.entries()) {
    if (
      !item ||
      typeof item !== 'object' ||
      Array.isArray(item) ||
      Object.keys(item).length !== fields.length ||
      fields.some((k) => typeof item[k] !== 'string' || !item[k].trim())
    )
      invalid(i + '번 증빙의 항목 누락 또는 형식 오류')
    const row = Object.fromEntries(fields.map((k) => [k, item[k]])) as Entry
    if (!known.has(row.ruleId) || records.has(row.ruleId))
      invalid('알 수 없거나 중복된 규칙 ' + row.ruleId)
    if (
      !isDate(row.reviewedOn) ||
      !isDate(row.reviewBy) ||
      row.reviewBy < row.reviewedOn ||
      !['pass', 'fail', 'not-applicable'].includes(row.result)
    )
      invalid(row.ruleId + ' 검토일 또는 결과 오류')
    records.set(row.ruleId, row)
  }
  return records
}

function reviewKey(report: Report, policy: Policy, row: RuleTrace) {
  const related = report.trace.rules.filter(
    (r) => r === row || row.linkedRuleIds.includes(r.ruleId),
  )
  const feature = row.appliesTo
  const flag = feature === 'all' || feature === 'non-popup' ? null : policy.features[feature]
  const screens =
    row.engine === 'manual' && row.phase === '통합시험'
      ? [
          ...new Set(
            report.trace.rules.flatMap((r) =>
              r.engine === 'runtime' ? r.scopes.map((s) => s.unit) : [],
            ),
          ),
        ].sort()
      : []
  const scope = related.map((r) => [
    r.ruleId,
    r.revision,
    r.basis.map((b) => [b.sourceId, b.edition, b.clause]),
    r.applicability.status,
    r.scopes,
    r.notes,
  ])
  return digest([
    report.target,
    policy.agency,
    policy.audience,
    policy.style,
    feature,
    flag,
    screens,
    scope,
  ])
}

export function verifyEvidence(report: Report, policy: Policy, text: string | null): EvidenceCheck {
  const records = entries(text, new Set(report.trace.rules.map((r) => r.ruleId)))
  const result: EvidenceCheck = { issues: [], rows: [] }
  for (const row of report.trace.rules) {
    const { ruleId, applicability } = row
    const issue = (reason: string) => result.issues.push({ ruleId, reason })
    if (applicability.status === 'excluded') continue
    if (applicability.status === 'pending') {
      issue(applicability.reason)
      continue
    }
    const verdict = report.rules.find((r) => r.ruleId === ruleId)?.verdict
    if (verdict === 'not-run') issue('검사 미실행')
    if (row.level === 'required') {
      if (verdict === 'fail') issue('필수 자동 검사 미준수')
      if (report.baseline?.needsReview.some((i) => i.ruleId === ruleId && i.reason !== 'manual'))
        issue('기준선 재검토 필요')
    }
    if (row.engine !== 'manual' && !row.notes.some((n) => n.kind === 'review')) continue
    const key = reviewKey(report, policy, row)
    const record = records.get(ruleId) ?? null
    result.rows.push({ ruleId, reviewKey: key, record })
    if (!record) issue('증빙 누락')
    else if (record.reviewKey !== key) issue('기준 또는 범위 변경')
    else if (record.reviewedOn > policy.asOf) issue('검토일이 기준일 이후')
    else if (record.reviewBy < policy.asOf) issue('재검토 기한 경과')
    else if (record.result === 'fail') issue('수동 검토 미준수')
  }
  return result
}
