import { MANIFEST } from '../catalog/manifest.js'
import type { Rule } from '../catalog/types.js'
import { diff } from './diff.js'
import { verifiedEntries } from './history.js'
import type { RecordEntry } from './records.js'
import { status } from './status.js'

export function review(
  previous: RecordEntry[],
  candidate: RecordEntry[],
  asOf: string,
  referenceHistory = previous,
) {
  const current = status(candidate, asOf)
  const impact = diff(previous, candidate, referenceHistory)
  const blockers = current.documents.flatMap((d) =>
    d.alerts.filter((a) => a !== 'scheduled').map((reason) => ({ sourceId: d.sourceId, reason })),
  )
  const tasks = impact.documents.map((doc) => {
    const clauses = doc.changes.map((change) => ({
      clause: change.clause,
      removed: doc.missingClauses.includes(change.clause),
      unmapped: change.unmapped,
      rules: change.rules.map((rule) => {
        const info: Rule = MANIFEST.rules.find((r) => r.id === rule.ruleId)!
        return {
          ...rule,
          title: info.title,
          owner: info.owner ?? null,
          phase: info.phase ?? null,
          review: info.review,
          evidence: info.evidence,
        }
      }),
    }))
    return {
      sourceId: doc.sourceId,
      previousEdition: doc.previousEdition,
      edition: doc.edition,
      reasons: doc.reasons,
      documentWide: doc.documentWide,
      clauses,
    }
  })
  const removed = impact.documents.filter((d) => d.edition === null).map((d) => d.sourceId)
  const rules = tasks.flatMap((t) => t.clauses.flatMap((c) => c.rules))
  return {
    ...current,
    catalogHash: MANIFEST.hash,
    ready: !blockers.length && !impact.brokenReferences.length && !removed.length,
    blockers,
    removed,
    brokenReferences: impact.brokenReferences,
    summary: {
      documents: tasks.length,
      unmapped: tasks.flatMap((t) => t.clauses).filter((c) => c.unmapped).length,
      automatic: new Set(rules.filter((r) => r.engine !== 'manual').map((r) => r.ruleId)).size,
      manual: new Set(rules.filter((r) => r.engine === 'manual').map((r) => r.ruleId)).size,
    },
    tasks,
  }
}

export function pendingReview(root: string, asOf: string) {
  const entries = verifiedEntries(root)
  const current = entries.at(-1)!.records
  // 다른 문서의 이력이 추가돼도 미검토 개정은 마지막 검토 완료 판과 비교한다.
  const baseline = new Map<string, RecordEntry>()
  for (const entry of entries)
    for (const row of entry.records) if (row.state !== 'pending') baseline.set(row.sourceId, row)
  return review(
    [...baseline.values()],
    current,
    asOf,
    entries.flatMap((e) => e.records),
  )
}
