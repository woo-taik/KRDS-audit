import { it, expect } from 'vitest'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { RULES } from '../catalog/rules.js'
import { resolveScope } from '../catalog/resolve-scope.js'
import { ConfigError, parseConfig } from '../config/parse-config.js'
import { verifyEvidence } from '../report/evidence.js'
import { serveFixture } from '../test/serve-fixture.js'
import { runCheck } from './run-check.js'
import { parseArgs } from './parse-args.js'

const project = (name: string) => join(process.cwd(), 'fixtures', 'projects', name)
const config = (name: string) =>
  JSON.parse(readFileSync(join(project(name), 'krds.config.json'), 'utf8'))

it('사업 유형·기능·예외와 미확인 상태를 구별한다', () => {
  const input = config('internal')
  const exception = {
    ruleId: 'krds/no-hash-href',
    reason: '발주 범위',
    evidenceRef: 'R-1',
    reviewBy: '2026-12-29',
  }
  input.policy.exceptions = [
    exception,
    { ...exception, ruleId: 'krds/motion-reduce' },
    { ...exception, ruleId: 'krds/global-reduced-motion', reviewBy: '2026-12-28' },
  ]
  delete input.policy.features.login
  const policy = parseConfig(JSON.stringify(input)).policy
  const plan = resolveScope(policy, [])
  expect(plan.get('krds/gov-banner')?.status).toBe('pending')
  expect(plan.get('krds/no-hash-href')?.status).toBe('pending')
  expect(plan.get('krds/motion-reduce')?.status).toBe('excluded')
  expect(plan.get('krds/global-reduced-motion')?.status).toBe('pending')
  expect(plan.get('krds/quality-5-1-1')?.status).toBe('pending')
  expect(plan.get('krds/quality-4-1-1')?.status).toBe('active')
  expect(plan.get('krds/manual-search-relevance')?.status).toBe('excluded')
  expect(resolveScope(null, ['krds/no-hash-href']).get('krds/no-hash-href')?.reason).toContain(
    '사유 미기록',
  )
})

it('판 불일치, 잘못된 날짜, 누락 시나리오와 설정 충돌을 거부한다', () => {
  const p = config('public')
  const internal = config('internal')
  for (const invalid of [
    { ...p, policy: { ...p.policy, catalogVersion: '1.0.0' } },
    { ...p, policy: { ...p.policy, asOf: '2026-02-29' } },
    { ...p, policy: { ...p.policy, unexpected: true } },
    { ...p, notApplicable: ['krds/gov-banner'] },
    { ...p, runtime: { ...p.runtime, scenarios: {} } },
    { ...p, policy: internal.policy },
  ])
    expect(() => parseConfig(JSON.stringify(invalid))).toThrow(ConfigError)
  expect(() => parseArgs(['verify-evidence', '.', '--update-baseline'], '.')).toThrow()
})

it.each(['internal', 'public'])(
  '%s 사업의 조항, 증빙, 판정 개정 영향을 분리한다',
  async (name) => {
    const target = project(name)
    const server = await serveFixture(target)
    try {
      const parsed = parseArgs(
        ['verify-evidence', target, '--url', server.baseUrl, '--format', 'md,json,sarif'],
        '.',
      )
      if (parsed.kind !== 'check') throw new Error('검수 명령 누락')
      const { report, exitCode, outputs } = await runCheck(parsed.options, 'test')
      const { rules, policy, verification } = report.trace
      if (!policy || !verification) throw new Error('증빙 판정 누락')
      expect(report.rules.filter((r) => r.verdict === 'fail')).toEqual([])
      expect(exitCode).toBe(1)
      expect(outputs.find((o) => o.path.endsWith('.md'))?.text).toContain('## 재검수 목록')
      expect(
        JSON.parse(outputs.find((o) => o.path.endsWith('.sarif'))!.text).runs[0].properties
          .verification,
      ).toEqual(verification)
      for (const [doc, count] of [
        ['KWCAG', 33],
        ['MOIS', 43],
      ] as const) {
        const clauses = rules.filter(
          (r) => r.engine === 'manual' && r.basis.some((b) => b.doc === doc && b.role === 'direct'),
        )
        expect(clauses).toHaveLength(count)
        expect(new Set(clauses.map((r) => r.basis[0]?.clause)).size).toBe(count)
        expect(clauses.every((r) => r.review && r.evidence && r.owner && r.phase)).toBe(true)
      }
      const active = name === 'public'
      expect(rules.find((r) => r.ruleId === 'krds/search-on-every-screen')?.completed).toBe(
        active ? 1 : 0,
      )
      expect(verification.rows.some((r) => r.ruleId === 'krds/quality-6-1-1')).toBe(active)
      expect(verification.rows.some((r) => r.ruleId === 'krds/quality-4-1-1')).toBe(true)
      const records = verification.rows.map(({ ruleId, reviewKey }) => ({
        ruleId,
        reviewKey,
        requirementId: 'R1',
        taskId: 'T1',
        evidenceRef: 'A1',
        reviewer: '시험자',
        reviewedOn: '2026-12-01',
        reviewBy: '2026-12-29',
        result: 'pass',
        reason: '시험용',
      }))
      const checked = () => verifyEvidence(report, policy, JSON.stringify(records)).issues
      expect(checked()).toEqual([])
      const first = records[0]!
      first.reviewBy = '2026-12-28'
      expect(checked()).toEqual([{ ruleId: first.ruleId, reason: '재검토 기한 경과' }])
      first.reviewBy = '2026-12-29'
      first.result = 'fail'
      expect(checked()).toHaveLength(1)
      first.result = 'pass'
      expect(() => verifyEvidence(report, policy, JSON.stringify([first, first]))).toThrow(
        ConfigError,
      )
      expect(() => verifyEvidence(report, policy, '{')).toThrow(ConfigError)
      const title = rules.find((r) => r.ruleId === 'krds/document-title')!
      title.revision++
      report.trace.catalog.version = '2.0.1'
      expect(checked()).toEqual([{ ruleId: 'krds/kwcag-6-4-2', reason: '기준 또는 범위 변경' }])
      expect(RULES.find((r) => r.id === title.ruleId)?.revision).toBe(1)
    } finally {
      await server.close()
    }
  },
  60000,
)
