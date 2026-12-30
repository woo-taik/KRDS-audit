import { compareText } from '../engines/compare.js'
import { readFile } from 'node:fs/promises'
import { compareBaseline, parseBaseline, snapshotOf } from './baseline.js'
import { scopeKey } from './scope-key.js'
import type { Report } from './types.js'

export function parseReport(text: string): Report {
  const report = JSON.parse(text) as Report
  if (
    report?.tool?.name !== 'krds-audit' ||
    report.trace?.schemaVersion !== 3 ||
    !report.target?.trim() ||
    !Array.isArray(report.rules) ||
    !Array.isArray(report.trace.rules) ||
    !report.rules.length
  )
    throw Error('krds-audit 스키마 3 보고서 필요')
  const seen = new Set<string>()
  if (report.trace.rules.length !== report.rules.length) throw Error('검사 기록 수 불일치')
  for (const rule of report.rules) {
    const row = report.trace.rules.find((t) => t.ruleId === rule.ruleId)
    if (
      !row ||
      seen.has(rule.ruleId) ||
      !Array.isArray(rule.findings) ||
      !Array.isArray(row.notes) ||
      !Array.isArray(row.scopes) ||
      !['static', 'css', 'runtime', 'manual'].includes(row.engine) ||
      !['required', 'recommended', 'excellent'].includes(row.level) ||
      !['pass', 'fail', 'not-run', 'not-applicable', 'manual'].includes(rule.verdict) ||
      !['active', 'excluded', 'pending'].includes(row.applicability.status)
    )
      throw Error('규칙 기록 오류')
    seen.add(rule.ruleId)
    if (
      (rule.verdict === 'fail') !== !!rule.findings.length ||
      rule.findings.some((f) => f.ruleId !== row.ruleId || !['page', 'source'].includes(f.kind)) ||
      row.scopes.some((s) => s.ruleId !== row.ruleId || s.revision !== row.revision)
    )
      throw Error('위반과 규칙 기록 불일치')
    if (
      ['pass', 'fail'].includes(rule.verdict) &&
      (!row.scopes.length || row.engine === 'manual' || row.applicability.status !== 'active')
    )
      throw Error('실행 범위 누락')
  }
  const snapshot = snapshotOf(report)
  if (snapshot.units.length) parseBaseline(JSON.stringify(snapshot))
  return report
}

export function compareReports(previous: Report, current: Report) {
  const before = snapshotOf(previous)
  const after = snapshotOf(current)
  const priorReviews = new Set(
    previous.trace.rules.flatMap((row) =>
      row.notes
        .filter((n) => n.kind === 'review')
        .map((n) => scopeKey({ ruleId: row.ruleId, unit: n.unit })),
    ),
  )
  // 이전 측정이 보류된 범위도 신규·해소 계산에서 분리한다.
  const comparison = compareBaseline(
    before,
    current.target,
    current.trace,
    current.rules,
    priorReviews,
  )
  const changed = new Set(comparison.needsReview.map(scopeKey))
  const old = new Set(before.units.flatMap((u) => u.fingerprints))
  const persistent = after.units
    .filter((u) => !changed.has(scopeKey(u)))
    .flatMap((u) => u.fingerprints)
    .filter((f) => old.has(f) && !comparison.added.includes(f))
    .sort()
  const manual = current.rules
    .filter((r) => r.verdict === 'manual')
    .map((r) => r.ruleId)
    .sort()
  const notRun = current.rules
    .filter((r) => r.verdict === 'not-run')
    .map((r) => r.ruleId)
    .sort()
  const describe = (report: Report, ids: string[]) => {
    const selected = new Set(ids)
    return report.trace.rules
      .flatMap((row) =>
        report.rules
          .find((r) => r.ruleId === row.ruleId)!
          .findings.filter((f) => selected.has(f.fingerprint))
          .map((f) => ({
            ruleId: row.ruleId,
            level: row.level,
            fingerprint: f.fingerprint,
            location:
              f.kind === 'source'
                ? f.file + ':' + f.line
                : f.route + ' @' + f.viewport + ' ' + f.selector,
          })),
      )
      .sort((a, b) => compareText(a.fingerprint, b.fingerprint))
  }
  const added = describe(current, comparison.added)
  const resolved = describe(previous, comparison.resolved)
  const continuing = describe(current, persistent)
  return {
    previous: previous.target,
    current: current.target,
    previousCatalog: comparison.previousCatalog,
    currentCatalog: { version: after.catalogVersion, hash: after.catalogHash },
    added,
    resolved,
    persistent: continuing,
    uncompared: describe(previous, comparison.uncompared),
    skipped: comparison.skipped,
    needsReview: comparison.needsReview,
    manual,
    notRun,
  }
}

export async function comparisonReport(a: string, b: string, gate: string) {
  const data = compareReports(
    parseReport(await readFile(a, 'utf8')),
    parseReport(await readFile(b, 'utf8')),
  )
  const lines = ['# KRDS 검사 비교', data.previous + ' → ' + data.current]
  for (const [title, items] of [
    ['신규', data.added],
    ['해소', data.resolved],
    ['지속', data.persistent],
    ['미비교', data.uncompared],
  ] as const) {
    lines.push(
      '',
      '## ' + title + ' ' + items.length,
      ...items.map((f) => '- ' + f.ruleId + ' ' + f.level + ' ' + f.location + ' ' + f.fingerprint),
    )
  }
  lines.push(
    '',
    '## 범위 변경 및 재검토',
    ...data.skipped.map((s) => '- 이전 ' + s.ruleId + ' ' + s.unit + ' ' + s.reason),
    ...data.needsReview.map((s) => '- 현재 ' + s.ruleId + ' ' + s.unit + ' ' + s.reason),
    '',
    '## 미실행',
    ...data.notRun.map((id) => '- ' + id),
    '',
    '## 수동 검토',
    ...data.manual.map((id) => '- ' + id),
  )
  return {
    data,
    markdown: lines.join('\n') + '\n',
    blocked: data.added.some(
      (f) => gate === 'all-new' || (gate === 'required-new' && f.level === 'required'),
    ),
  }
}
