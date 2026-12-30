import { RULES } from '../catalog/rules.js'
import { serveFixture } from '../test/serve-fixture.js'
import { TEST_RUNTIME_CONFIG } from '../test/runtime-config.js'
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ConfigError } from '../config/parse-config.js'
import { serializeBaseline } from '../report/baseline.js'
import { CLEAN_CSS } from '../test/clean-css.js'
import { makeTarget, type TempTarget } from '../test/temp-target.js'
import { runCheck } from './run-check.js'
import type { CheckOptions } from './types.js'

const CONFIG = JSON.stringify({ name: 't', sources: ['src/**/*.tsx'], css: ['src/app.css'] })

let target: TempTarget | null = null

afterEach(() => {
  target?.remove()
  target = null
})

const setup = (files: Record<string, string> = {}) => {
  target = makeTarget({
    'krds.config.json': CONFIG,
    'src/app.css': CLEAN_CSS,
    'src/a.tsx': 'export const A = () => <a href="#">x</a>',
    ...files,
  })
  return target.root
}

const options = (root: string, overrides: Partial<CheckOptions> = {}): CheckOptions => ({
  target: root,
  url: null,
  formats: ['md'],
  outDir: join(root, 'reports', 'krds'),
  updateBaseline: false,
  ...overrides,
})

const verdictOf = (result: Awaited<ReturnType<typeof runCheck>>, id: string) =>
  result.report.rules.find((rule) => rule.ruleId === id)?.verdict

describe('runCheck', () => {
  it('--url이 없으면 화면 규칙은 검사 안 함이고, 기준선 없이 미준수가 있으면 1이다', async () => {
    const result = await runCheck(options(setup()), '0.1.0')

    expect(verdictOf(result, 'krds/no-hash-href')).toBe('fail')
    expect(verdictOf(result, 'krds/min-font-size')).toBe('pass')
    expect(verdictOf(result, 'krds/high-contrast-mode')).toBe('pass')
    expect(verdictOf(result, 'krds/gov-banner')).toBe('not-run')
    expect(result.report.baseline).toBeNull()
    expect(result.exitCode).toBe(1)
  })

  it('위반이 없으면 0이다', async () => {
    const root = setup({ 'src/a.tsx': 'export const A = () => <a href="/x">x</a>' })

    expect((await runCheck(options(root), '0.1.0')).exitCode).toBe(0)
  })

  it('형식마다 outDir/krds-report.<형식>을 경로 순으로 낸다', async () => {
    const root = setup()
    const result = await runCheck(options(root, { formats: ['md', 'json'] }), '0.1.0')

    expect(result.outputs.map((o) => o.path)).toEqual([
      join(root, 'reports', 'krds', 'krds-report.json'),
      join(root, 'reports', 'krds', 'krds-report.md'),
    ])
    expect(JSON.parse(result.outputs[0]?.text ?? '')).toEqual(result.report)
    expect(result.outputs[1]?.text.startsWith('# KRDS 검사 결과 — t\n')).toBe(true)
  })

  it('기준선에 다 있으면 미준수가 있어도 0이고, 새 위반이 생기면 1이다', async () => {
    const root = setup()
    const first = await runCheck(options(root), '0.1.0')
    const known = first.report.rules.flatMap((rule) => rule.findings).map((f) => f.fingerprint)
    const withBaseline = setup({ 'krds-baseline.json': serializeBaseline(known) })

    const same = await runCheck(options(withBaseline), '0.1.0')
    expect(same.report.baseline).toMatchObject({ added: [], resolved: [] })
    expect(same.exitCode).toBe(0)

    const grown = setup({
      'krds-baseline.json': serializeBaseline(known),
      'src/b.tsx': 'export const B = () => <a href="#">y</a>',
    })
    const result = await runCheck(options(grown), '0.1.0')
    expect(result.report.baseline?.added).toHaveLength(1)
    expect(result.exitCode).toBe(1)
  })

  it('--update-baseline이면 견주지 않고 v2 기준선을 내고 0이다', async () => {
    const root = setup()
    const result = await runCheck(options(root, { updateBaseline: true }), '0.1.0')
    const fingerprints = result.report.rules
      .flatMap((rule) => rule.findings)
      .map((f) => f.fingerprint)

    expect(result.report.baseline).toBeNull()
    const output = result.outputs.find((o) => o.exclusive)!
    expect(output.path).toBe(join(root, 'krds-baseline.json'))
    const saved = JSON.parse(output.text)
    expect(saved.version).toBe(2)
    expect(saved.units.flatMap((u: { fingerprints: string[] }) => u.fingerprints)).toEqual(
      fingerprints,
    )
    expect(result.exitCode).toBe(0)
  })

  it('설정에 runtime이 없으면 --url이 있어도 화면 규칙은 검사 안 함이다', async () => {
    const result = await runCheck(options(setup(), { url: 'http://127.0.0.1:9' }), '0.1.0')

    expect(verdictOf(result, 'krds/gov-banner')).toBe('not-run')
  })

  it('설정 파일이 없거나 틀리면 ConfigError다', async () => {
    target = makeTarget({ 'src/a.tsx': '' })
    await expect(runCheck(options(target.root), '0.1.0')).rejects.toBeInstanceOf(ConfigError)

    target.remove()
    target = makeTarget({ 'krds.config.json': '{"name": 1}' })
    await expect(runCheck(options(target.root), '0.1.0')).rejects.toBeInstanceOf(ConfigError)
  })
})
describe('검사 범위와 기준선 보호', () => {
  it('glob이 빈 경우 정적 규칙은 통과가 아니며 기준선을 저장할 수 없다', async () => {
    const root = setup({
      'krds.config.json': JSON.stringify({ ...JSON.parse(CONFIG), sources: ['none/**'] }),
    })
    expect(verdictOf(await runCheck(options(root), 'test'), 'krds/min-font-size')).toBe('not-run')
    await expect(runCheck(options(root, { updateBaseline: true }), 'test')).rejects.toThrow(
      /sources/,
    )
  })
  it('읽을 수 없거나 깨진 기준선을 초기화하지 않는다', async () => {
    const root = setup({ 'krds-baseline.json': '{' })
    for (const updateBaseline of [true, false])
      await expect(runCheck(options(root, { updateBaseline }), 'test')).rejects.toBeInstanceOf(
        ConfigError,
      )
  })
  it('제외된 규칙의 과거 위반을 해소했다고 보고하지 않는다', async () => {
    const root = setup({
      'krds-baseline.json': serializeBaseline(['aaaaaaaaaaaaaaaa']),
      'krds.config.json': JSON.stringify({
        ...JSON.parse(CONFIG),
        notApplicable: ['krds/no-hash-href'],
      }),
    })
    const { report } = await runCheck(options(root), 'test')
    expect(report.baseline).toMatchObject({ resolved: [], uncompared: ['aaaaaaaaaaaaaaaa'] })
  })
})

describe('실제 기준선 전환', () => {
  it('v1은 그대로 두고 후보를 한 번만 생성하고 승인과 복구 후에도 같은 결과다', async () => {
    const root = setup()
    const path = join(root, 'krds-baseline.json')
    const v1 = serializeBaseline(['1234567890abcdef'])
    writeFileSync(path, v1)
    const opts = options(root, { formats: ['json', 'md', 'sarif'] })
    const before = await runCheck(opts, 'test')
    const candidate = (await runCheck({ ...opts, updateBaseline: true }, 'test')).outputs.find(
      (o) => o.exclusive,
    )!
    expect(candidate.path).toBe(path + '.candidate')
    writeFileSync(candidate.path, candidate.text)
    await expect(runCheck({ ...opts, updateBaseline: true }, 'test')).rejects.toThrow(/후보/)
    expect(readFileSync(path, 'utf8')).toBe(v1)
    writeFileSync(path, candidate.text)
    const approved = await runCheck(opts, 'test')
    expect(approved.exitCode).toBe(0)
    expect(approved.report.baseline).toMatchObject({
      version: 2,
      added: [],
      resolved: [],
      uncompared: [],
      needsReview: [],
    })
    expect((await runCheck(opts, 'test')).outputs).toEqual(approved.outputs)
    writeFileSync(path, v1)
    expect((await runCheck(opts, 'test')).outputs).toEqual(before.outputs)
  })
  it('파일이 아닌 기준선 경로는 읽기 오류다', async () => {
    const root = setup()
    mkdirSync(join(root, 'krds-baseline.json'))
    await expect(runCheck(options(root), 'test')).rejects.toThrow(/읽기 실패/)
  })
  it('설정된 화면을 생략한 채 기준선을 만들지 않는다', async () => {
    const root = setup({
      'krds.config.json': JSON.stringify({
        ...JSON.parse(CONFIG),
        notApplicable: [
          'krds/search-input-on-results',
          'krds/search-result-count',
          'krds/search-scope-shown',
          'krds/search-reset-conditions',
        ],
        runtime: {
          routes: [{ path: '/' }],
          selectors: { search: 's', banner: 'b', zoomIn: 'i', zoomOut: 'o', textSample: 'p' },
        },
      }),
    })
    await expect(runCheck(options(root, { updateBaseline: true }), 'test')).rejects.toThrow(/--url/)
  })
  it('v2에서는 같은 범위의 수정만 해소로 처리한다', async () => {
    const root = setup()
    const output = (await runCheck(options(root, { updateBaseline: true }), 'test')).outputs.find(
      (o) => o.exclusive,
    )!
    const file = join(root, 'krds-baseline.json')
    writeFileSync(file, output.text)
    writeFileSync(join(root, 'src/a.tsx'), 'export const A=()=> <a href="/x">x</a>')
    expect((await runCheck(options(root), 'test')).report.baseline?.resolved).toHaveLength(1)
    writeFileSync(join(root, 'src/b.tsx'), 'export const B=()=> <a href="#">x</a>')
    expect((await runCheck(options(root), 'test')).report.baseline?.added).toHaveLength(1)
    for (const [field, value, reason] of [
      ['revision', 2, 'revision'],
      ['scopeHash', '0'.repeat(64), 'scope'],
      ['engineVersion', 'y', 'engine'],
      ['target', 'other', 'target'],
    ] as const) {
      const saved = JSON.parse(output.text)
      if (field === 'target') saved.target = value
      else
        saved.units.find((u: { ruleId: string }) => u.ruleId === 'krds/no-hash-href')[field] = value
      writeFileSync(file, JSON.stringify(saved))
      const result = await runCheck(options(root), 'test')
      expect(result.exitCode).toBe(1)
      expect(result.report.baseline).toMatchObject({ added: [], resolved: [] })
      expect(result.report.baseline?.needsReview.some((r) => r.reason === reason)).toBe(true)
      expect(result.report.rules.flatMap((r) => r.findings)[0]?.isNew).toBeNull()
    }
  })
})
it('실제 화면을 생략하거나 폭을 바꾸어도 예전 화면의 위반이 해소되지 않는다', async () => {
  const notApplicable = RULES.filter(
    (r) => r.engine === 'runtime' && r.id !== 'krds/gov-banner',
  ).map((r) => r.id)
  const config = (viewports: number[]) =>
    JSON.stringify({
      ...JSON.parse(CONFIG),
      runtime: { ...TEST_RUNTIME_CONFIG, viewports },
      notApplicable,
    })
  const root = setup({ 'krds.config.json': config([360, 1280]), 'index.html': '<main>본문</main>' })
  const server = await serveFixture(root)
  try {
    const opts = options(root, { url: server.baseUrl })
    const result = await runCheck({ ...opts, updateBaseline: true }, 'test')
    writeFileSync(join(root, 'krds-baseline.json'), result.outputs.find((o) => o.exclusive)!.text)
    const skipped = await runCheck(options(root), 'test')
    expect(skipped.report.baseline?.uncompared).toHaveLength(2)
    expect(skipped.report.baseline?.resolved).toEqual([])
    writeFileSync(join(root, 'krds.config.json'), config([720, 1280]))
    writeFileSync(join(root, 'index.html'), '<header data-banner>배너</header>')
    const changed = await runCheck(opts, 'test')
    expect(changed.report.baseline?.resolved).toHaveLength(1)
    expect(changed.report.baseline?.uncompared).toHaveLength(1)
    expect(changed.report.baseline?.needsReview).toMatchObject([
      { reason: 'new-unit', unit: '["/",720]' },
    ])
  } finally {
    await server.close()
  }
}, 60000)
it('신규 필수 정책은 권장을 출력하고 검수는 별도로 미실행과 증빙을 검사한다', async () => {
  const policy = {
    catalogVersion: '2.1.1',
    agency: 'central',
    audience: 'public',
    style: 'standard',
    asOf: '2026-12-29',
    features: { login: true, application: false, zoom: false, search: false },
    gate: 'required-new',
  }
  const root = setup({
    'krds.config.json': JSON.stringify({ ...JSON.parse(CONFIG), policy }),
    'src/a.tsx': 'export const A = () => <p>제목</p>',
    'src/app.css': CLEAN_CSS.split('\n')
      .filter((l) => !l.includes('prefers-reduced-motion'))
      .join('\n'),
  })
  const result = await runCheck(options(root), 'test')
  expect(result.exitCode).toBe(0)
  expect(verdictOf(result, 'krds/global-reduced-motion')).toBe('fail')
  const checked = await runCheck(options(root, { verifyEvidence: true }), 'test')
  expect(checked.exitCode).toBe(1)
  expect(checked.report.trace.verification?.issues).toContainEqual({
    ruleId: 'krds/gov-banner',
    reason: '검사 미실행',
  })
  writeFileSync(join(root, 'krds-evidence.json'), '[{}]')
  await expect(runCheck(options(root, { verifyEvidence: true }), 'test')).rejects.toThrow(
    ConfigError,
  )
  writeFileSync(join(root, 'src/a.tsx'), 'export const A=()=> <a href="#">x</a>')
  expect((await runCheck(options(root), 'test')).exitCode).toBe(1)
})
