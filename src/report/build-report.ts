import type { RuleId } from '../catalog/rules.js'
import { compareText } from '../engines/compare.js'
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
  const state = input.plan?.get(rule.id as RuleId)?.status
  if (state === 'excluded') return 'not-applicable'
  if (state === 'pending') return 'manual'
  if (rule.engine === 'manual') return 'manual'
  if (notApplicable.has(rule.id)) return 'not-applicable'
  if (!input.ranEngines.has(rule.engine)) return 'not-run'
  if (input.scopes && !input.scopes.some((s) => s.ruleId === rule.id)) return 'not-run'
  if (hasFindings) return 'fail'
  const notes = input.notes?.filter((n) => n.ruleId === rule.id) ?? []
  if (notes.some((n) => n.kind === 'review')) return 'manual'
  if (
    notes.length &&
    input.scopes
      ?.filter((s) => s.ruleId === rule.id)
      .every((s) => notes.some((n) => n.unit === s.unit))
  )
    return 'not-applicable'
  return 'pass'
}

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
    schemaVersion: 3,
    policy: input.policy ?? null,
    verification: null,
    catalog: catalogInfo(rules),
    rules: rules.map(
      ({
        id: ruleId,
        revision,
        basis,
        review,
        evidence,
        engine,
        appliesTo,
        scenario,
        owner,
        phase,
        level,
      }) => {
        const verdict = verdicts.get(ruleId)
        let reason = '검사 완료'
        if (verdict === 'manual') reason = '수동 검토 필요'
        if (verdict === 'not-applicable') reason = '설정에서 제외 (사유 미기록)'
        if (verdict === 'not-run')
          reason = input.ranEngines.has(engine) ? '적용 대상 없음' : '엔진 미실행 또는 입력 없음'
        const applicability = input.plan?.get(ruleId as RuleId) ?? {
          status: 'active' as const,
          reason: '기본 적용',
        }
        const notes = (input.notes ?? [])
          .filter((n) => n.ruleId === ruleId)
          .sort((a, b) => compareText(JSON.stringify(a), JSON.stringify(b)))
        const scopes = input.scopes?.filter((s) => s.ruleId === ruleId) ?? []
        let attempted = scopes.length
        if (attempted && input.counts && (engine === 'static' || engine === 'css'))
          attempted = input.counts[engine]
        const completed =
          attempted -
          scopes.filter((s) => notes.some((n) => n.kind === 'review' && n.unit === s.unit)).length
        if (applicability.status !== 'active') reason = applicability.reason
        if (notes.length && verdict === 'not-applicable') reason = '검사 대상 없음'
        if (notes.some((n) => n.kind === 'review')) reason = '측정 보류 · 추가 검토 필요'
        return {
          level,
          linkedRuleIds:
            engine === 'manual'
              ? rules
                  .filter(
                    (r) =>
                      r.engine !== 'manual' &&
                      r.basis.some((b) =>
                        basis.some((a) => a.sourceId === b.sourceId && a.clause === b.clause),
                      ),
                  )
                  .map((r) => r.id)
                  .sort()
              : [],
          owner: owner ?? (engine === 'manual' ? '서비스 검수자' : '개발 담당자'),
          phase: phase ?? (engine === 'manual' ? '통합시험' : '개발'),
          attempted,
          completed,
          applicability,
          notes,
          ruleId,
          scopes,
          revision,
          basis,
          review,
          evidence,
          engine,
          appliesTo,
          scenario,
          reason,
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
