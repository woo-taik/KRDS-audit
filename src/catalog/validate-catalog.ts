import { CLAUSES, DOCUMENTS } from './basis.js'
import { isDate } from '../standards/date.js'
import type { SourceDocument, Basis } from './types.js'
import type { CatalogIssue, CatalogProblem, Rule } from './types.js'

const ID_PATTERN = /^krds\/[a-z0-9]+(-[a-z0-9]+)*$/

function secure(url: string) {
  try {
    return new URL(url).protocol === 'https:'
  } catch {
    return false
  }
}
const blank = (text: string) => text.trim().length === 0

/**
 * 규칙 목록이 보고서의 정본이 될 자격을 갖췄는지 본다. 문제가 없으면 빈 배열이다.
 * 결과는 목록 순서대로, 한 규칙 안에서는 `CatalogProblem` 선언 순서대로 낸다.
 */
export function validateCatalog(rules: readonly Rule[]): CatalogIssue[] {
  const seen = new Set<string>()
  const issues: CatalogIssue[] = []

  for (const rule of rules) {
    const problems: CatalogProblem[] = []

    if (seen.has(rule.id)) problems.push('duplicate-id')
    seen.add(rule.id)
    if (!ID_PATTERN.test(rule.id)) problems.push('malformed-id')
    if (blank(rule.title)) problems.push('empty-title')
    if (rule.basis.length === 0) problems.push('no-basis')
    if (rule.basis.some((basis) => !secure(basis.url))) {
      problems.push('insecure-basis-url')
    }
    if (blank(rule.detect)) problems.push('empty-detect')
    if (blank(rule.fix)) problems.push('empty-fix')
    if (!Number.isSafeInteger(rule.revision) || rule.revision < 1) problems.push('invalid-revision')
    if (
      rule.basis.some(
        (b) =>
          !CLAUSES.some(
            (c) =>
              c.sourceId === b.sourceId &&
              c.edition === b.edition &&
              c.clause === b.clause &&
              c.doc === b.doc,
          ),
      )
    )
      problems.push('unknown-clause')
    if (
      Object.entries(rule.params).some(
        ([k, v]) => !['minPx', 'steps'].includes(k) || !Number.isSafeInteger(v) || v <= 0,
      )
    )
      problems.push('invalid-parameters')
    if (
      (rule.scenario !== null && (rule.engine !== 'runtime' || rule.appliesTo !== 'search')) ||
      (['zoom', 'non-popup'].includes(rule.appliesTo) && rule.engine !== 'runtime')
    )
      problems.push('invalid-scope')
    if (blank(rule.review) || (rule.engine === 'manual' && !rule.evidence?.trim()))
      problems.push('missing-review')

    for (const problem of problems) issues.push({ ruleId: rule.id, problem })
  }

  return issues
}

export function validateSources(
  documents: readonly SourceDocument[] = DOCUMENTS,
  clauses: readonly Basis[] = CLAUSES,
): string[] {
  const issues: string[] = []
  const ids = new Set<string>()
  for (const doc of documents) {
    const id = doc.sourceId
    if (ids.has(id) || blank(id) || blank(doc.edition) || !secure(doc.noticeUrl)) issues.push(id)
    ids.add(id)
    const dates = [doc.announcedOn, doc.effectiveFrom, doc.effectiveUntil]
    if (
      dates.some((d) => d !== null && !isDate(d)) ||
      (doc.effectiveUntil && doc.effectiveFrom && doc.effectiveUntil < doc.effectiveFrom) ||
      (dates.includes(null) && blank(doc.note))
    )
      issues.push(id)
  }
  const keys = new Set<string>()
  for (const c of clauses) {
    const key = c.sourceId + '/' + c.clause
    if (
      keys.has(key) ||
      blank(c.clause) ||
      blank(c.ref) ||
      !secure(c.url) ||
      !documents.some(
        (d) => d.sourceId === c.sourceId && d.edition === c.edition && d.doc === c.doc,
      )
    )
      issues.push(key)
    keys.add(key)
  }
  return issues.sort()
}

export function validateRetirements(
  rules: readonly Rule[],
  retired: readonly { id: string; replacedBy: string | null; reason: string }[],
) {
  const active = new Set(rules.map((r) => r.id))
  const seen = new Set<string>()
  const errors: string[] = []
  for (const { id, replacedBy, reason } of retired) {
    if (
      !ID_PATTERN.test(id) ||
      active.has(id) ||
      seen.has(id) ||
      blank(reason) ||
      (replacedBy !== null && !active.has(replacedBy))
    )
      errors.push(id)
    seen.add(id)
  }
  return errors.sort()
}
