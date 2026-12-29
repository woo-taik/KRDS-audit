import type { Rule } from './types.js'
import { RULES, type RuleId } from './rules.js'
import type { Policy } from '../config/types.js'

export type Applicability = { status: 'active' | 'excluded' | 'pending'; reason: string }
export function resolveScope(
  policy: Policy | null,
  legacy: readonly RuleId[],
  bannerConfigured = false,
) {
  const plan = new Map<RuleId, Applicability>()
  for (const rule of RULES) {
    const setting = rule.appliesTo
    const item: Applicability = { status: 'active', reason: '기본 적용' }
    const exception = policy?.exceptions.find((e) => e.ruleId === rule.id)
    if (!policy) {
      if (legacy.includes(rule.id) && rule.engine !== 'manual') {
        item.status = 'excluded'
        item.reason = '설정에서 제외 (사유 미기록)'
      }
    } else {
      item.reason = [policy.agency, policy.audience, policy.style].join(' · ')
      if (setting !== 'all' && setting !== 'non-popup') {
        const value = policy.features[setting]
        if (value === false) {
          item.status = 'excluded'
          item.reason = setting + ' 기능 미제공'
        } else if (value === null) {
          item.status = 'pending'
          item.reason = setting + ' 적용 여부 미확인'
        }
      }
      if (
        'internalSelectorRequired' in rule &&
        rule.internalSelectorRequired &&
        policy.audience === 'internal' &&
        !bannerConfigured
      ) {
        item.status = 'pending'
        item.reason = '내부 서비스 배너 적용 범위 검토'
      }
      if (exception) {
        const detail =
          exception.reason + ' (' + exception.evidenceRef + ', ' + exception.reviewBy + ')'
        if (exception.reviewBy < policy.asOf) {
          item.status = 'pending'
          item.reason = '예외 검토 기한 경과 · ' + detail
        } else if (rule.level === 'required' && item.status !== 'excluded') {
          item.status = 'pending'
          item.reason = '필수 항목 예외 검토 · ' + detail
        } else {
          item.status = 'excluded'
          item.reason = '사업 예외 · ' + detail
        }
      }
    }
    plan.set(rule.id, item)
  }
  return plan
}
export function excludesPopup(rule: Rule) {
  return rule.appliesTo === 'non-popup' || rule.excludePopup === true
}
