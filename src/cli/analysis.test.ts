import { it, expect } from 'vitest'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { makeTarget } from '../test/temp-target.js'
import { parseArgs } from './parse-args.js'
import { main } from './main.js'
import { runCheck } from './run-check.js'
import { inventory } from './routes.js'
import { compareReports, parseReport } from '../report/compare-reports.js'
import { parseConfig } from '../config/parse-config.js'
import { TEST_RUNTIME_CONFIG } from '../test/runtime-config.js'

const date = '2026-12-30'
const source = (text: string) => [{ file: 'routes.tsx', text }]
const route = (path: string) => ({ path, popup: false, ready: null })
const config = { name: 'sample', sources: ['*.tsx'], css: [] }
it('중첩 경로, 동적 예제, 중복, 팝업, 인증, 별칭, 제외 기한을 구분한다', () => {
  const files =
    source(`const view=<Route path="/x"><Route path={":id"}/><Route path={expr}/></Route>
 const paths=[{path:'/x'},{path:'/login'}]
 switch(pathname){case '/old':case '/other':break}`)
  const rows = [route('/x/2?q=a'), route('/x'), route('/x')]
  const plan = [
    { path: '/x/:id', kind: 'dynamic', example: '/x/2?q=a' },
    { path: '/old', kind: 'alias', example: '/x' },
    { path: '/login', kind: 'auth' },
    { path: '/other', kind: 'exclude', reason: '승인', reviewBy: date },
    { path: '/x', kind: 'popup' },
  ]
  const report = inventory(files, rows, plan, date)
  expect(report.unresolved).toEqual(['routes.tsx:1'])
  expect(report.rows.find((r) => r.path === '/x')?.issues).toEqual([
    'duplicate-definition',
    'duplicate-route',
    'popup-mismatch',
  ])
  expect(report.rows.find((r) => r.kind === 'auth')?.issues).toEqual(['missing'])
  expect(report.rows.find((r) => r.kind === 'dynamic')?.issues).toEqual([])
  expect(report.rows.find((r) => r.kind === 'exclude')?.issues).toEqual([])
  expect(
    inventory(files, rows, plan, '2026-12-31').rows.find((r) => r.kind === 'exclude')?.issues,
  ).toContain('expired')
  expect(inventory(source('const x={path:"/user/:id"}'), [], [], null).rows[0]!.issues).toContain(
    'dynamic-example',
  )
  expect(inventory([], [], [], null).rows).toEqual([])
  for (const bad of [
    {},
    [{}],
    [plan[0], plan[0]],
    [{ path: '/x', kind: 'exclude' }],
    [{ path: '/x', kind: 'dynamic', example: 'https://example.invalid' }],
  ])
    expect(() => inventory([], [], bad, date)).toThrow()
  expect(() => inventory([], [], plan, null)).toThrow()
})
it('기존 문자열과 검색 후보 목록 및 선택적 동작 설정을 읽는다', () => {
  const input = (search: unknown) =>
    parseConfig(
      JSON.stringify({
        ...config,
        notApplicable: [
          'krds/search-input-on-results',
          'krds/search-result-count',
          'krds/search-reset-conditions',
          'krds/search-scope-shown',
        ],
        runtime: {
          ...TEST_RUNTIME_CONFIG,
          selectors: {
            ...TEST_RUNTIME_CONFIG.selectors,
            search,
            searchReady: '#form',
            modalTrigger: '#open',
          },
        },
      }),
    )
  expect(input(['#a', '#b']).runtime?.selectors.search).toEqual(['#a', '#b'])
  expect(input('#a').runtime?.selectors.search).toBe('#a')
  expect(() => input([])).toThrow()
})
it('분석 명령은 전용 옵션과 입력 수를 검증한다', () => {
  for (const args of [
    ['routes'],
    ['compare', 'a'],
    ['compare', 'a', 'b', '--gate', 'bad'],
    ['compare', 'a', 'b', '--url', 'x'],
    ['routes', 'a', '--format', 'sarif'],
    ['check', 'a', '--plan', 'x'],
  ])
    expect(() => parseArgs(args, '.')).toThrow()
})
it('실제 보고서 비교와 범위 보고서를 실행하고 신규 필수 위반만 차단한다', async () => {
  const t = makeTarget({
    'krds.config.json': JSON.stringify(config),
    'index.tsx': 'const view=<Route path="/missing"/>',
  })
  const files = new Map<string, string>()
  const io = {
    stdout: () => {},
    stderr: () => {},
    writeFile: async (path: string, text: string) => {
      files.set(path, text)
    },
  }
  const run = (...args: string[]) => main(args, t.root, io)
  const capture = async (name: string) => {
    const result = await runCheck(
      { target: t.root, outDir: t.root, url: null, updateBaseline: false, formats: ['json'] },
      'test',
    )
    const text = result.outputs[0]!.text
    writeFileSync(join(t.root, name), text)
    return parseReport(text)
  }
  try {
    expect(await run('routes', '.', '--format', 'md,json')).toBe(1)
    expect(files.get(join(t.root, 'reports/krds/krds-routes.md'))).toContain('/missing')
    writeFileSync(
      join(t.root, 'plan.json'),
      JSON.stringify([{ path: '/missing', kind: 'exclude', reason: '내부', reviewBy: date }]),
    )
    expect(await run('routes', '.', '--plan', 'plan.json', '--as-of', date)).toBe(0)
    const clean = await capture('old.json')
    writeFileSync(join(t.root, 'index.tsx'), 'const view=<p className="text-[12px]">작음</p>')
    const dirty = await capture('new.json')
    const args = ['compare', 'old.json', 'new.json', '--format', 'md,json']
    expect(await run(...args)).toBe(0)
    expect(await run(...args, '--gate', 'required-new')).toBe(1)
    expect(files.get(join(t.root, 'reports/krds/krds-compare.md'))).toContain('신규 2')
    expect(compareReports(dirty, dirty).persistent).toHaveLength(2)
    expect(compareReports(dirty, clean).resolved).toHaveLength(2)
    expect(compareReports(dirty, { ...clean, target: 'other' }).uncompared).toHaveLength(2)
    const row = clean.trace.rules.find((r) => r.ruleId === 'krds/no-px-font-size')!
    const paused = structuredClone(dirty)
    const held = paused.trace.rules.find((r) => r.ruleId === row.ruleId)!
    held.notes.push({
      ruleId: 'krds/no-px-font-size',
      unit: 'static',
      kind: 'review',
      detail: '검토',
      selector: 'x',
      axeId: null,
    })
    const partial = compareReports(paused, clean)
    expect(partial.resolved).toHaveLength(1)
    expect(partial.uncompared).toHaveLength(1)
    writeFileSync(join(t.root, 'paused.json'), JSON.stringify(paused))
    expect(await run('compare', 'paused.json', 'old.json', '--gate', 'all-new')).toBe(0)
    expect(files.get(join(t.root, 'reports/krds/krds-compare.md'))).toContain('manual')
    const damaged = structuredClone(clean)
    damaged.trace.rules.pop()
    expect(() => parseReport(JSON.stringify(damaged))).toThrow('수 불일치')
    damaged.trace.rules = structuredClone(clean.trace.rules)
    damaged.trace.rules[0]!.scopes[0]!.revision++
    expect(() => parseReport(JSON.stringify(damaged))).toThrow('규칙 기록 불일치')
    damaged.trace.rules[0]!.ruleId = 'unknown'
    expect(() => parseReport(JSON.stringify(damaged))).toThrow('규칙 기록 오류')
    writeFileSync(join(t.root, 'krds-compare.json'), JSON.stringify(clean))
    expect(
      await run('compare', 'krds-compare.json', 'new.json', '--format', 'json', '--out', '.'),
    ).toBe(2)
    row.scopes[0]!.revision++
    expect(compareReports(dirty, clean).skipped.some((s) => s.reason === 'revision')).toBe(true)
    row.scopes = []
    expect(compareReports(dirty, clean).uncompared).toHaveLength(1)
    expect(() => parseReport(JSON.stringify(clean))).toThrow()
    expect(() => parseReport('{}')).toThrow()
    expect(await run('compare', 'plan.json', 'new.json')).toBe(2)
    expect(await run('compare', 'old.json', 'new.json', '--out', '.', '--format', 'json')).toBe(0)
    expect(await run('compare', 'missing.json', 'new.json')).toBe(2)
  } finally {
    t.remove()
  }
}, 30000)
it('빈 루트 case와 팝업, 제외와 실제 등록의 충돌을 찾는다', () => {
  const result = inventory(
    source("switch(path){case '': case '/p':break} const routes=[{path:'sub'}, {path:'/ignore'}]"),
    [route('/'), { ...route('/p'), popup: true }, route('/ignore')],
    [{ path: '/ignore', kind: 'exclude', reason: '확인', reviewBy: date }],
    date,
  )
  expect(result.summary.declared).toBe(3)
  expect(result.rows.find((r) => r.path === '/p')?.kind).toBe('popup')
  expect(result.rows.find((r) => r.path === '/ignore')?.issues).toContain('excluded-but-configured')
  expect(result.unresolved).toHaveLength(1)
  expect(inventory([], [], [], null).ready).toBe(false)
})
