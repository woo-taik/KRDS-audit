import { compareText } from '../engines/compare.js'
import { MANIFEST } from '../catalog/manifest.js'
import { refKey, type RecordEntry, type Reference } from './records.js'

function reverseLinks(documents: RecordEntry[]) {
  const graph = new Map<string, Set<string>>()
  for (const doc of documents)
    for (const change of doc.changes)
      for (const ref of change.references) {
        const key = refKey(ref)
        const parents = graph.get(key) ?? new Set<string>()
        parents.add(refKey({ sourceId: doc.sourceId, clause: change.clause }))
        graph.set(key, parents)
      }
  return graph
}

function pathsFrom(ref: Reference, graph: Map<string, Set<string>>) {
  const paths = new Map([[refKey(ref), [ref]]])
  for (const [key, path] of paths) {
    for (const parent of [...(graph.get(key) ?? [])].sort()) {
      if (paths.has(parent)) continue
      const [sourceId, clause] = JSON.parse(parent) as [string, string]
      paths.set(parent, [...path, { sourceId, clause }])
    }
  }
  return paths
}

function impacts(ref: Reference, graphs: Map<string, Set<string>>[]) {
  // 구판과 신판의 서로 다른 인용을 합치면 어느 판에도 없는 연결이 생긴다.
  const paths = graphs.map((graph) => pathsFrom(ref, graph))
  const rules = MANIFEST.rules.flatMap((r) => {
    const matches = paths.flatMap((p) =>
      r.basis.flatMap((b) => {
        const path = p.get(refKey(b))
        return path ? [path] : []
      }),
    )
    const path = matches.sort(
      (a, b) => a.length - b.length || compareText(JSON.stringify(a), JSON.stringify(b)),
    )[0]
    if (!path) return []
    return [
      {
        ruleId: r.id,
        revision: r.revision,
        engine: r.engine,
        fixture: r.engine === 'manual' ? null : 'fixtures/' + r.engine + '/' + r.id.slice(5),
        path,
      },
    ]
  })
  return { ...ref, unmapped: rules.length === 0, rules }
}

export function diff(
  previous: RecordEntry[],
  candidate: RecordEntry[],
  referenceHistory = previous,
) {
  const sorted = [...candidate].sort((a, b) => compareText(a.sourceId, b.sourceId))
  const graphs = [reverseLinks(previous), reverseLinks(sorted)]
  const listed = (docs: RecordEntry[]) =>
    new Set(
      docs.flatMap((d) => d.changes.map((c) => refKey({ sourceId: d.sourceId, clause: c.clause }))),
    )
  const priorClauses = listed(referenceHistory)
  const clauses = listed(candidate)
  const known = new Set(candidate.map((d) => d.sourceId))
  const brokenReferences = sorted.flatMap((d) =>
    d.changes.flatMap((c) =>
      c.references
        .filter(
          (r) => !known.has(r.sourceId) || (priorClauses.has(refKey(r)) && !clauses.has(refKey(r))),
        )
        .map((ref) => ({
          sourceId: d.sourceId,
          clause: c.clause,
          ref,
          reason: known.has(ref.sourceId) ? 'removed-clause' : 'missing-source',
        })),
    ),
  )
  const before = new Map(previous.map((d) => [d.sourceId, d]))
  const after = new Map(candidate.map((d) => [d.sourceId, d]))
  const ids = [...new Set([...before.keys(), ...after.keys()])].sort()
  const documents = []
  for (const sourceId of ids) {
    const old = before.get(sourceId)
    const next = after.get(sourceId)
    const reasons: string[] = []
    if (!old) reasons.push('new')
    if (!next) reasons.push('missing')
    if (next && old) {
      for (const key of [
        'edition',
        'noticeUrl',
        'attachmentSha256',
        'effectiveFrom',
        'announcedOn',
        'documentAsOf',
        'changes',
      ] as const) {
        if (JSON.stringify(next[key]) !== JSON.stringify(old[key])) reasons.push(key)
      }
    }
    if (!reasons.length) continue
    const refs = new Set(next?.changes.map((c) => c.clause))
    const removed = old?.changes.filter((c) => !refs.has(c.clause)) ?? []
    const missingClauses = removed.map((c) => c.clause).sort()
    // 조항 정보가 없을 때만 문서 전체를 예비 검토 대상으로 삼는다.
    const documentWide = refs.size === 0
    if (next && old)
      for (const change of next.changes) {
        const prior = old.changes.find((c) => c.clause === change.clause)
        if (change.sha256 && JSON.stringify(change) === JSON.stringify(prior))
          refs.delete(change.clause)
      }
    for (const key of missingClauses) refs.add(key)
    if (documentWide) {
      for (const r of MANIFEST.rules)
        for (const b of r.basis) if (b.sourceId === sourceId) refs.add(b.clause)
      for (const d of [...previous, ...candidate])
        for (const c of d.changes)
          for (const ref of c.references) if (ref.sourceId === sourceId) refs.add(ref.clause)
    }
    const changes = [...refs].sort().map((clause) => ({
      ...impacts({ sourceId, clause }, graphs),
      previous: old?.changes.find((c) => c.clause === clause) ?? null,
      current: next?.changes.find((c) => c.clause === clause) ?? null,
    }))
    documents.push({
      sourceId,
      previousEdition: old?.edition ?? null,
      edition: next?.edition ?? null,
      reasons,
      previousHash: old?.attachmentSha256 ?? null,
      hash: next?.attachmentSha256 ?? null,
      state: next?.state ?? null,
      reviewReason: next?.reviewReason ?? null,
      reviewerRole: next?.reviewerRole ?? null,
      documentWide,
      missingClauses,
      changes,
    })
  }
  return {
    catalogVersion: MANIFEST.version,
    documents,
    brokenReferences,
    issues: sorted
      .filter((d) => d.failure || !d.attachmentSha256)
      .map((d) => ({ sourceId: d.sourceId, failure: d.failure, missingHash: !d.attachmentSha256 })),
  }
}
