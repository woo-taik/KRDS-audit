import { catalogInfo } from '../catalog/manifest.js'
import type { ReportTrace } from './types.js'
import type { Rule, Verdict } from '../catalog/types.js'
import { compareBaseline } from './baseline.js'
import { assignFingerprints } from './fingerprint.js'
import type { BuildReportInput, FingerprintedFinding, Report, RuleVerdict } from './types.js'

function verdictOf(
  rule: Rule,
  input: BuildReportInput,
  notApplicable: ReadonlySet<string>,
  hasFindings: boolean,
): Verdict {
  if (rule.engine === 'manual') return 'manual'
  if (notApplicable.has(rule.id)) return 'not-applicable'
  if (!input.ranEngines.has(rule.engine)) return 'not-run'
  if (input.scopes && !input.scopes.some((s) => s.ruleId === rule.id)) return 'not-run'
  if (hasFindings) return 'fail'
  return 'pass'
}

/**
 * 규칙마다 판정한다. 위에서부터 처음 맞는 것이 판정이다.
 * 1. 엔진이 `manual` → `manual`
 * 2. 설정이 해당 없다고 했다 → `not-applicable`
 * 3. 엔진을 돌리지 않았다 → `not-run`
 * 4. 위반이 있다 → `fail`
 * 5. 그 밖 → `pass`
 * 기준선은 `fail` 규칙의 위반만 견준다. 카탈로그에 없는 규칙의 위반은 던진다.
 */
export function buildReport(rules: readonly Rule[], input: BuildReportInput): Report {
  const known = new Set(rules.map((rule) => rule.id))
  for (const finding of input.findings) {
    if (!known.has(finding.ruleId))
      throw new Error(`카탈로그에 없는 규칙의 위반이다: ${finding.ruleId}`)
  }

  const notApplicable = new Set<string>(input.notApplicable)
  const verdicts = new Map(
    rules.map((rule) => [
      rule.id,
      verdictOf(
        rule,
        input,
        notApplicable,
        input.findings.some((finding) => finding.ruleId === rule.id),
      ),
    ]),
  )

  const failing = assignFingerprints(
    input.findings.filter((finding) => verdicts.get(finding.ruleId) === 'fail'),
  )
  const findings: FingerprintedFinding[] = failing.map((f) => ({ ...f, isNew: null }))

  const summary: Record<Verdict, number> = {
    pass: 0,
    fail: 0,
    'not-applicable': 0,
    'not-run': 0,
    manual: 0,
  }
  const ruleVerdicts: RuleVerdict[] = rules.map((rule) => {
    const verdict = verdicts.get(rule.id) ?? 'pass'
    summary[verdict] += 1

    return {
      ruleId: rule.id as RuleVerdict['ruleId'],
      verdict,
      findings: findings.filter((finding) => finding.ruleId === rule.id),
    }
  })

  const trace: ReportTrace = {
    schemaVersion: 2,
    catalog: catalogInfo(rules),
    rules: rules.map(
      ({ id: ruleId, revision, basis, review, evidence, engine, appliesTo, scenario }) => {
        const verdict = verdicts.get(ruleId)
        let reason = '검사 완료'
        if (verdict === 'manual') reason = '수동 검토 필요'
        if (verdict === 'not-applicable') reason = '설정에서 제외 (사유 미기록)'
        if (verdict === 'not-run')
          reason = input.ranEngines.has(engine) ? '적용 대상 없음' : '엔진 미실행 또는 입력 없음'
        return {
          ruleId,
          revision,
          basis,
          review,
          evidence,
          engine,
          appliesTo,
          scenario,
          reason,
          scopes: input.scopes?.filter((s) => s.ruleId === ruleId) ?? [],
        }
      },
    ),
  }
  const baseline = input.baseline
    ? compareBaseline(input.baseline, input.target, trace, ruleVerdicts)
    : null
  if (baseline) {
    const added = new Set(baseline.added)
    const pending = new Set(baseline.needsReview.flatMap((r) => r.fingerprints))
    for (const f of findings) if (!pending.has(f.fingerprint)) f.isNew = added.has(f.fingerprint)
  }
  return {
    tool: { name: 'krds-audit', version: input.toolVersion },
    target: input.target,
    summary,
    rules: ruleVerdicts,
    baseline,
    trace,
  }
}
