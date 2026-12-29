import type { Applicability } from '../catalog/resolve-scope.js'
import type { Policy } from '../config/types.js'
import type { ReviewNote } from '../engines/runtime/types.js'
import type { EvidenceCheck } from './evidence.js'
import type { catalogInfo } from '../catalog/manifest.js'
import type { RuleId } from '../catalog/rules.js'
import type { Rule, Engine, Verdict } from '../catalog/types.js'
import type { PageFinding, SourceFinding } from '../engines/types.js'

/** 엔진 셋이 낸 위반을 한 줄로 세운 것. */
export type AuditFinding = ({ kind: 'source' } & SourceFinding) | ({ kind: 'page' } & PageFinding)

/**
 * 식별자를 단 위반. 식별자는 줄·칸을 쓰지 않아 위에 코드가 늘어도 그대로다.
 * `isNew`는 기준선과 견준 결과이고, 기준선 없이 돌리면 null이다.
 */
export type FingerprintedFinding = AuditFinding & {
  fingerprint: string
  isNew: boolean | null
}

export type RuleVerdict = {
  ruleId: RuleId
  verdict: Verdict
  /** `fail`일 때만 비지 않는다. */
  findings: FingerprintedFinding[]
}

export type LegacyBaseline = {
  version: 1
  /** 정렬했고 겹치지 않는다. */
  fingerprints: string[]
}

export type Scope = {
  ruleId: string
  unit: string
  scopeHash: string
  engineVersion: string
  revision: number
}
export type BaselineUnit = Scope & { fingerprints: string[] }
export type BaselineV2 = {
  version: 2
  target: string
  catalogVersion: string
  catalogHash: string
  units: BaselineUnit[]
}
export type Baseline = LegacyBaseline | BaselineV2
export type ComparisonIssue = {
  ruleId: string
  unit: string
  reason:
    | 'new-unit'
    | 'revision'
    | 'scope'
    | 'engine'
    | 'target'
    | 'not-run'
    | 'not-applicable'
    | 'retired'
    | 'manual'
  fingerprints: string[]
}
export type BaselineComparison = {
  previousCatalog: { version: string; hash: string } | null
  version: 1 | 2
  added: string[]
  resolved: string[]
  uncompared: string[]
  skipped: ComparisonIssue[]
  needsReview: ComparisonIssue[]
}
export type RuleTrace = Pick<
  Rule,
  'level' | 'revision' | 'basis' | 'review' | 'appliesTo' | 'scenario' | 'evidence' | 'engine'
> & {
  ruleId: string
  linkedRuleIds: string[]
  reason: string
  attempted: number
  completed: number
  notes: ReviewNote[]
  applicability: Applicability
  owner: string
  phase: string
  scopes: Scope[]
}
export type ReportTrace = {
  schemaVersion: 3
  policy: Policy | null
  verification: EvidenceCheck | null
  catalog: ReturnType<typeof catalogInfo>
  rules: RuleTrace[]
}

export type BuildReportInput = {
  /** 보고서 머리에 쓸 대상 이름. */
  target: string
  toolVersion: string
  findings: readonly AuditFinding[]
  /** 이번에 돌린 엔진. 빠진 엔진의 규칙은 `not-run`이다. */
  ranEngines: ReadonlySet<Engine>
  /** 대상 설정이 해당 없다고 적은 규칙. 위반이 있어도 버린다. */
  notApplicable: ReadonlySet<RuleId>
  scopes?: readonly Scope[]
  counts?: { static: number; css: number }
  plan?: ReadonlyMap<RuleId, Applicability>
  policy?: Policy | null
  notes?: ReviewNote[]
  baseline: Baseline | null
}

/** 시각을 담지 않는다 — 같은 입력이면 같은 보고서여야 해서다. */
export type Report = {
  tool: { name: 'krds-audit'; version: string }
  target: string
  summary: Record<Verdict, number>
  /** 카탈로그 순서. */
  rules: RuleVerdict[]
  baseline: BaselineComparison | null
  trace: ReportTrace
}
