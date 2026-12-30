import { compareText } from '../engines/compare.js'
import { pageUnit, scopeKey } from './scope-key.js'
import type {
  Baseline,
  BaselineComparison,
  BaselineV2,
  BaselineUnit,
  ComparisonIssue,
  Report,
  RuleVerdict,
  ReportTrace,
} from './types.js'

const unique = (values: string[]) => [...new Set(values)].sort(compareText)
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim()
const hash = (v: unknown): v is string => text(v) && /^[a-f0-9]{64}$/.test(v)
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(text)

export function parseBaseline(raw: string): Baseline {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    throw new Error('기준선 JSON 형식 오류')
  }
  if (!object(data)) throw new Error('기준선은 객체여야 한다')
  if (data.version === 1) {
    if (!strings(data.fingerprints)) throw new Error('fingerprints는 문자열 배열이어야 한다')
    return { version: 1, fingerprints: data.fingerprints }
  }
  if (
    data.version !== 2 ||
    !text(data.target) ||
    !text(data.catalogVersion) ||
    !hash(data.catalogHash) ||
    !Array.isArray(data.units) ||
    !data.units.length
  )
    throw new Error('기준선 version 또는 v2 머리 오류')
  const keys = new Set<string>()
  const seen = new Set<string>()
  const units: BaselineUnit[] = data.units.map((item: unknown, i: number) => {
    if (
      !object(item) ||
      !text(item.ruleId) ||
      !text(item.unit) ||
      !hash(item.scopeHash) ||
      !text(item.engineVersion) ||
      typeof item.revision !== 'number' ||
      !Number.isSafeInteger(item.revision) ||
      item.revision < 1 ||
      !strings(item.fingerprints)
    )
      throw new Error('기준선 units[' + i + '] 오류')
    const { ruleId, unit, scopeHash, engineVersion, revision, fingerprints } = item
    const key = scopeKey({ ruleId, unit })
    if (keys.has(key)) throw new Error('중복 검사 범위: ' + key)
    keys.add(key)
    for (const id of fingerprints) {
      if (!/^[0-9a-f]{16}$/.test(id) || seen.has(id))
        throw new Error('잘못된 또는 중복된 식별자: ' + id)
      seen.add(id)
    }
    return { ruleId, unit, scopeHash, engineVersion, revision, fingerprints: fingerprints.sort() }
  })
  return {
    version: 2,
    target: data.target,
    catalogVersion: data.catalogVersion,
    catalogHash: data.catalogHash,
    units: units.sort(byUnit),
  }
}

const byUnit = (a: BaselineUnit, b: BaselineUnit) => compareText(scopeKey(a), scopeKey(b))

export function serializeBaseline(data: readonly string[] | BaselineV2): string {
  if ('version' in data) return JSON.stringify(parseBaseline(JSON.stringify(data)), null, 2) + '\n'
  return JSON.stringify({ version: 1, fingerprints: unique([...data]) }, null, 2) + '\n'
}

export function snapshotOf({
  target,
  trace,
  rules,
}: Pick<Report, 'target' | 'trace' | 'rules'>): BaselineV2 {
  const units: BaselineUnit[] = []
  for (const row of trace.rules) {
    const result = rules.find((r) => r.ruleId === row.ruleId)
    if (!result || row.engine === 'manual' || row.applicability.status !== 'active') continue
    const group = new Map(row.scopes.map((s) => [s.unit, { ...s, fingerprints: [] as string[] }]))
    for (const f of result.findings) {
      let key: string = f.kind === 'source' ? row.engine : 'scenario'
      if (f.kind === 'page' && !group.has('scenario')) key = pageUnit(f.route, f.viewport)
      const entry = group.get(key)
      if (!entry) throw new Error('위반의 검사 범위 누락: ' + f.ruleId)
      entry.fingerprints.push(f.fingerprint)
    }
    for (const entry of group.values()) {
      entry.fingerprints.sort()
      units.push(entry)
    }
  }
  return {
    version: 2,
    target,
    catalogVersion: trace.catalog.version,
    catalogHash: trace.catalog.hash,
    units: units.sort(byUnit),
  }
}

function difference(current: string[], previous: string[]) {
  const known = new Set(previous)
  return unique(current.filter((id) => !known.has(id)))
}

function changed(old: BaselineUnit | null, now: BaselineUnit): ComparisonIssue['reason'] | null {
  if (!old) return 'new-unit'
  if (old.revision !== now.revision) return 'revision'
  if (old.engineVersion !== now.engineVersion) return 'engine'
  if (old.scopeHash !== now.scopeHash) return 'scope'
  return null
}

export function compareBaseline(
  previous: Baseline,
  target: string,
  trace: ReportTrace,
  rules: RuleVerdict[],
  previousReviews: ReadonlySet<string> = new Set(),
): BaselineComparison {
  if (previous.version === 1) {
    const current = rules.flatMap((r) => r.findings.map((f) => f.fingerprint))
    return {
      version: 1,
      previousCatalog: null,
      added: difference(current, previous.fingerprints),
      resolved: [],
      uncompared: difference(previous.fingerprints, current),
      skipped: [],
      needsReview: [],
    }
  }
  const current = snapshotOf({ target, trace, rules })
  const old = new Map(previous.units.map((u) => [scopeKey(u), u]))
  const result: BaselineComparison = {
    version: 2,
    previousCatalog: { version: previous.catalogVersion, hash: previous.catalogHash },
    added: [],
    resolved: [],
    uncompared: [],
    skipped: [],
    needsReview: [],
  }
  const skip = (u: BaselineUnit, reason: ComparisonIssue['reason']) => {
    result.skipped.push({ ruleId: u.ruleId, unit: u.unit, reason, fingerprints: u.fingerprints })
    result.uncompared.push(...u.fingerprints)
  }
  for (const now of current.units) {
    const key = scopeKey(now)
    const before = old.get(key) ?? null
    old.delete(key)
    let reason = previous.target === target ? changed(before, now) : 'target'
    if (
      previousReviews.has(key) ||
      trace.rules
        .find((r) => r.ruleId === now.ruleId)
        ?.notes.some((n) => n.unit === now.unit && n.kind === 'review')
    )
      reason = 'manual'
    if (reason) {
      if (before) skip(before, reason)
      result.needsReview.push({
        ruleId: now.ruleId,
        unit: now.unit,
        reason,
        fingerprints: now.fingerprints,
      })
    } else if (before) {
      result.added.push(...difference(now.fingerprints, before.fingerprints))
      result.resolved.push(...difference(before.fingerprints, now.fingerprints))
    }
  }
  for (const unit of old.values()) {
    const status = rules.find((r) => r.ruleId === unit.ruleId)?.verdict ?? 'retired'
    if (status === 'pass' || status === 'fail') skip(unit, 'scope')
    else skip(unit, status)
  }
  result.skipped.sort((a, b) => compareText(scopeKey(a), scopeKey(b)))
  result.added.sort()
  result.resolved.sort()
  result.uncompared.sort()
  return result
}
