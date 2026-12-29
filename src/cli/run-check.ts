import { resolveScope } from '../catalog/resolve-scope.js'
import { verifyEvidence } from '../report/evidence.js'
import type { ReviewNote } from '../engines/runtime/types.js'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { RULES } from '../catalog/rules.js'
import type { Engine } from '../catalog/types.js'
import { CONFIG_FILE, ConfigError, parseConfig } from '../config/parse-config.js'
import type { KrdsConfig } from '../config/types.js'
import { CSS_RULES } from '../engines/css/css-rules.js'
import { runCss } from '../engines/css/run-css.js'
import { readTailwindTheme } from '../engines/css/tailwind-theme.js'
import { compareText } from '../engines/compare.js'
import { runRuntime } from '../engines/runtime/run-runtime.js'
import { RUNTIME_RULES } from '../engines/runtime/runtime-rules.js'
import { runStatic } from '../engines/static/run-static.js'
import { STATIC_RULES } from '../engines/static/static-rules.js'
import type { PageFinding } from '../engines/types.js'
import { parseBaseline, serializeBaseline, snapshotOf } from '../report/baseline.js'
import { buildReport } from '../report/build-report.js'
import { renderJson } from '../report/render-json.js'
import { renderMarkdown } from '../report/render-markdown.js'
import { renderSarif } from '../report/render-sarif.js'
import type { AuditFinding, Baseline, Report } from '../report/types.js'
import { executionScopes } from '../report/scopes.js'
import { collectSources } from './collect-sources.js'
import type { CheckOptions, CheckResult, OutputFile, ReportFormat } from './types.js'

const readText = (path: string) =>
  readFile(path, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null
    throw new ConfigError('', path + ' 읽기 실패: ' + error.code)
  })

async function loadConfig(target: string): Promise<KrdsConfig> {
  const text = await readText(join(target, CONFIG_FILE))
  if (text === null) throw new ConfigError('', `${target}에 없다`)
  return parseConfig(text)
}

async function loadBaseline(path: string): Promise<Baseline | null> {
  const text = await readText(path)
  if (text === null) return null
  try {
    return parseBaseline(text)
  } catch (error) {
    throw new ConfigError('baseline', path + ' ' + (error as Error).message)
  }
}

async function runPages(
  url: string,
  config: KrdsConfig,
  notes: ReviewNote[],
): Promise<{ findings: PageFinding[]; version: string | null }> {
  if (!config.runtime) return { findings: [], version: null }

  const notApplicable = new Set<string>(config.notApplicable)
  const browser = await chromium.launch()
  try {
    const findings = await runRuntime({
      baseUrl: url,
      config: config.runtime,
      // 해당 없다고 한 규칙은 돌리지 않는다 — 시나리오가 비어 있는 규칙도 여기서 빠진다.
      rules: RUNTIME_RULES.filter((rule) => !notApplicable.has(rule.id)),
      browser,
      notes,
    })
    return { findings, version: browser.version() }
  } finally {
    await browser.close()
  }
}

function render(format: ReportFormat, report: Report): string {
  switch (format) {
    case 'md':
      return renderMarkdown(RULES, report)
    case 'json':
      return renderJson(report)
    case 'sarif':
      return renderSarif(RULES, report)
  }
}

function exitCodeOf(report: Report, updateBaseline: boolean): 0 | 1 {
  if (updateBaseline) return 0
  if (report.trace.verification) return report.trace.verification.issues.length ? 1 : 0
  const required = report.trace.policy?.gate === 'required-new'
  return report.rules.some((row) => {
    if (required && RULES.find((r) => r.id === row.ruleId)?.level !== 'required') return false
    return row.findings.some(
      (f) => !report.baseline || f.isNew === true || (!required && f.isNew === null),
    )
  })
    ? 1
    : 0
}

export async function runCheck(options: CheckOptions, toolVersion: string): Promise<CheckResult> {
  const { target } = options
  const original = await loadConfig(target)
  const plan = resolveScope(
    original.policy,
    original.notApplicable,
    Boolean(original.runtime?.selectors.banner),
  )
  const config = {
    ...original,
    notApplicable: [...plan.keys()].filter((id) => plan.get(id)?.status !== 'active'),
  }
  if (options.verifyEvidence && (!config.policy || options.updateBaseline))
    throw new ConfigError(
      'policy',
      '증빙 확인에는 사업 정책이 필요하며 기준선 생성과 함께 쓸 수 없다',
    )
  const notes: ReviewNote[] = []

  const baselinePath = join(target, ...config.baseline.split('/'))
  const baseline = await loadBaseline(baselinePath)
  const candidatePath = baseline ? baselinePath + '.candidate' : baselinePath
  const sources = await collectSources(target, config)
  if (options.updateBaseline) {
    if (config.sources.length && !sources.length)
      throw new ConfigError('sources', '대상 파일이 없어 기준선을 만들 수 없다')
    if (
      config.runtime &&
      !options.url &&
      RUNTIME_RULES.some((r) => !config.notApplicable.includes(r.id))
    )
      throw new ConfigError('runtime', '화면 검사 없이 기준선을 만들 수 없다 (--url 필요)')
    if (baseline && (await readText(candidatePath)) !== null)
      throw new ConfigError('baseline', '기존 후보 파일을 먼저 검토한다: ' + candidatePath)
  }
  const cssSources = await Promise.all(
    config.css.map(async (file, index) => {
      const text = await readText(join(target, ...file.split('/')))
      if (text === null) throw new ConfigError(`css[${index}]`, `파일이 없다: ${file}`)
      return { file, text }
    }),
  )
  const tailwindTheme = readTailwindTheme(target)
  const css = runCss(cssSources, {
    rules: cssSources.length ? CSS_RULES.filter((r) => !config.notApplicable.includes(r.id)) : [],
    tailwindTheme,
  })
  const staticFindings = runStatic(sources, {
    rules: STATIC_RULES.filter((r) => !config.notApplicable.includes(r.id)),
    config: config.static,
    resolveFontSize: css.resolveFontSize,
    globalReducedMotion: css.globalReducedMotion,
  })

  const ranEngines = new Set<Engine>()
  if (sources.length) ranEngines.add('static')
  if (cssSources.length) ranEngines.add('css')
  const pages =
    options.url && config.runtime
      ? await runPages(options.url, config, notes)
      : { findings: [], version: null }
  if (pages.version) ranEngines.add('runtime')
  const scopes = executionScopes(
    config,
    tailwindTheme?.text ?? null,
    options.url,
    pages.version,
    ranEngines,
  )
  const findings: AuditFinding[] = [
    ...css.findings.map((finding) => ({ kind: 'source' as const, ...finding })),
    ...staticFindings.map((finding) => ({ kind: 'source' as const, ...finding })),
    ...pages.findings.map((finding) => ({ kind: 'page' as const, ...finding })),
  ]

  const report = buildReport(RULES, {
    target: config.name,
    toolVersion,
    findings,
    ranEngines,
    notes,
    plan,
    policy: config.policy,
    counts: { static: sources.length, css: cssSources.length },
    notApplicable: new Set(config.notApplicable),
    baseline,
    scopes,
  })

  if (options.verifyEvidence && config.policy)
    report.trace.verification = verifyEvidence(
      report,
      config.policy,
      await readText(join(target, 'krds-evidence.json')),
    )
  const outputs: OutputFile[] = options.formats.map((format) => ({
    path: join(options.outDir, `krds-report.${format}`),
    text: render(format, report),
  }))
  const samePath = (a: string, b: string) => resolve(a).toLowerCase() === resolve(b).toLowerCase()
  if (
    outputs.some(
      (file) =>
        samePath(file.path, baselinePath) || samePath(file.path, baselinePath + '.candidate'),
    )
  )
    throw new ConfigError('baseline', '보고서 경로와 겹친다')
  if (options.updateBaseline) {
    if (
      notes.some((n) => n.kind === 'review') ||
      [...plan.values()].some((p) => p.status === 'pending')
    )
      throw new ConfigError('baseline', '미확정 검사 또는 적용 범위가 있어 기준선을 만들 수 없다')
    const snapshot = snapshotOf(report)
    if (!snapshot.units.length) throw new ConfigError('baseline', '완료된 검사 범위가 없다')
    outputs.push({ path: candidatePath, text: serializeBaseline(snapshot), exclusive: true })
  }

  return {
    report,
    outputs: outputs.sort((a, b) => compareText(a.path, b.path)),
    exitCode: exitCodeOf(report, options.updateBaseline),
  }
}
