import { snapshotOf } from './baseline.js'
import { KRDS_COLOR } from '../catalog/basis.js'
import { describe, expect, it } from 'vitest'
import type { RuleId } from '../catalog/rules.js'
import type { Engine, Rule } from '../catalog/types.js'
import { buildReport } from './build-report.js'
import { assignFingerprints } from './fingerprint.js'
import type { AuditFinding, BuildReportInput } from './types.js'

const rule = (id: RuleId, engine: Engine): Rule => ({
  revision: 1,
  appliesTo: 'all',
  scenario: null,
  params: {},
  review: '검토',
  evidence: '증빙',
  id,
  title: id,
  engine,
  level: 'required',
  basis: [{ ...KRDS_COLOR, doc: 'KRDS', ref: 'r', url: 'https://k/' }],
  detect: 'd',
  fix: 'f',
})

const RULES = [
  rule('krds/no-hash-href', 'static'),
  rule('krds/min-font-size', 'static'),
  rule('krds/high-contrast-mode', 'css'),
  rule('krds/gov-banner', 'runtime'),
  rule('krds/manual-search-relevance', 'manual'),
]

const hashHref = (line: number): AuditFinding => ({
  kind: 'source',
  ruleId: 'krds/no-hash-href',
  file: 'src/a.tsx',
  line,
  column: 1,
  snippet: `#${line}`,
})

const input = (overrides: Partial<BuildReportInput> = {}): BuildReportInput => ({
  target: 'sample',
  toolVersion: '0.1.0',
  findings: [],
  ranEngines: new Set(['static', 'css']),
  notApplicable: new Set(),
  baseline: null,
  ...overrides,
})

const verdicts = (report: ReturnType<typeof buildReport>) =>
  report.rules.map((r) => [r.ruleId, r.verdict])

describe('buildReport', () => {
  it('판정 순서: 수동 → 해당 없음 → 검사 안 함 → 미준수 → 준수', () => {
    const report = buildReport(
      RULES,
      input({
        findings: [hashHref(1), { ...hashHref(2), ruleId: 'krds/high-contrast-mode' }],
        notApplicable: new Set(['krds/high-contrast-mode', 'krds/manual-search-relevance']),
      }),
    )

    expect(verdicts(report)).toEqual([
      ['krds/no-hash-href', 'fail'],
      ['krds/min-font-size', 'pass'],
      ['krds/high-contrast-mode', 'not-applicable'],
      ['krds/gov-banner', 'not-run'],
      ['krds/manual-search-relevance', 'manual'],
    ])
    expect(report.summary).toEqual({
      pass: 1,
      fail: 1,
      'not-applicable': 1,
      'not-run': 1,
      manual: 1,
    })
  })

  it('미준수가 아닌 규칙은 위반을 들지 않는다', () => {
    const report = buildReport(
      RULES,
      input({
        findings: [{ ...hashHref(1), ruleId: 'krds/high-contrast-mode' }],
        notApplicable: new Set(['krds/high-contrast-mode']),
      }),
    )

    expect(report.rules.every((r) => r.verdict === 'fail' || r.findings.length === 0)).toBe(true)
  })

  it('위반을 정렬하고 식별자를 단다. 기준선이 없으면 isNew는 null이다', () => {
    const report = buildReport(RULES, input({ findings: [hashHref(9), hashHref(2)] }))
    const [fail] = report.rules

    expect(fail?.findings).toEqual(
      assignFingerprints([hashHref(2), hashHref(9)]).map((f) => ({ ...f, isNew: null })),
    )
    expect(report.baseline).toBeNull()
  })

  it('v1 새 위반을 표시하고 해소 여부는 미확정으로 둔다', () => {
    const [known] = assignFingerprints([hashHref(2)])
    const report = buildReport(
      RULES,
      input({
        findings: [hashHref(2), hashHref(9)],
        baseline: { version: 1, fingerprints: [known?.fingerprint ?? '', 'ffffffffffffffff'] },
      }),
    )
    const findings = report.rules[0]?.findings ?? []

    expect(findings.map((f) => [f.kind === 'source' && f.line, f.isNew])).toEqual([
      [2, false],
      [9, true],
    ])
    expect(report.baseline).toMatchObject({
      added: [findings[1]?.fingerprint],
      resolved: [],
      uncompared: ['ffffffffffffffff'],
    })
  })

  it('카탈로그에 없는 규칙의 위반은 던진다', () => {
    expect(() =>
      buildReport([rule('krds/min-font-size', 'static')], input({ findings: [hashHref(1)] })),
    ).toThrow(/krds\/no-hash-href/)
  })

  it('도구·대상을 머리에 싣는다', () => {
    expect(buildReport(RULES, input())).toMatchObject({
      tool: { name: 'krds-audit', version: '0.1.0' },
      target: 'sample',
    })
  })
})
it('화면 미실행으로 사라진 v1 식별자는 미비교다', () => {
  const [old] = assignFingerprints([
    {
      kind: 'page',
      ruleId: 'krds/gov-banner',
      route: '/',
      viewport: 360,
      selector: 'header',
      snippet: 'banner',
    },
  ])
  const fingerprints = [old!.fingerprint]
  const result = buildReport(RULES, input({ baseline: { version: 1, fingerprints } }))
  expect(result.baseline).toMatchObject({ resolved: [], uncompared: fingerprints })
})

describe('규칙 수명과 비교 범위', () => {
  const original = rule('krds/no-hash-href', 'static')
  const scopes = [
    {
      ruleId: original.id,
      unit: 'static',
      revision: 1,
      scopeHash: 'a'.repeat(64),
      engineVersion: 'test',
    },
  ]
  const originalInput = input({ scopes, findings: [hashHref(1)] })
  const first = buildReport([original], originalInput)
  const baseline = snapshotOf(first)
  it('문구 정정은 카탈로그 해시만 바꾸고 식별자와 비교 결과를 보존한다', () => {
    const report = buildReport([{ ...original, title: '정정' }], { ...originalInput, baseline })
    expect(report.trace.catalog.hash).not.toBe(baseline.catalogHash)
    expect(report.baseline).toMatchObject({
      added: [],
      resolved: [],
      uncompared: [],
      needsReview: [],
    })
    expect(report.rules[0]!.findings[0]).toMatchObject({
      fingerprint: first.rules[0]!.findings[0]!.fingerprint,
      isNew: false,
    })
  })
  it('폐지와 제외, 수동 전환은 해소가 아니다', () => {
    for (const [rules, reason] of [
      [[], 'retired'],
      [[original], 'not-applicable'],
      [[{ ...original, engine: 'manual' }], 'manual'],
    ] as const) {
      const result = buildReport(
        rules,
        input({ baseline, scopes: [], notApplicable: new Set(['krds/no-hash-href']) }),
      )
      expect(result.baseline).toMatchObject({
        resolved: [],
        skipped: [{ reason }],
        uncompared: baseline.units[0]!.fingerprints,
      })
    }
  })
})
it('동일 화면의 위반과 보류가 공존할 때 이전 위반을 해소로 세지 않는다', () => {
  const ruleId = 'krds/contrast'
  const rules = [rule(ruleId, 'runtime')]
  const unit = '["/",360]'
  const first = input({
    ranEngines: new Set(['runtime']),
    scopes: [{ ruleId, unit, scopeHash: 's', engineVersion: 'e', revision: 1 }],
    findings: [
      {
        kind: 'page',
        route: '/',
        ruleId,
        viewport: 360,
        selector: '#old',
        snippet: 'color-contrast',
      },
    ],
  })
  const baseline = snapshotOf(buildReport(rules, first))
  const result = buildReport(rules, {
    ...first,
    baseline,
    notes: [
      { ruleId, unit, selector: '#bg', kind: 'review', axeId: 'color-contrast', detail: '배경' },
    ],
    findings: [
      {
        kind: 'page',
        route: '/',
        ruleId,
        viewport: 360,
        selector: '#new',
        snippet: 'color-contrast',
      },
    ],
  })
  expect(result.rules[0]).toMatchObject({ verdict: 'fail', findings: [{ isNew: null }] })
  expect(result.trace.rules[0]).toMatchObject({ attempted: 1, completed: 0 })
  expect(result.baseline).toMatchObject({
    added: [],
    resolved: [],
    needsReview: [{ reason: 'manual' }],
  })
  expect(result.baseline?.uncompared).toHaveLength(1)
})
