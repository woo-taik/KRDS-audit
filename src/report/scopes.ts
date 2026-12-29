import { excludesPopup } from '../catalog/resolve-scope.js'
import { createRequire } from 'node:module'
import { digest } from '../catalog/manifest.js'
import { RULES } from '../catalog/rules.js'
import type { Engine } from '../catalog/types.js'
import type { KrdsConfig } from '../config/types.js'
import { RUNTIME_RULES } from '../engines/runtime/runtime-rules.js'
import { compareText } from '../engines/compare.js'
import { pageUnit, scopeKey } from './scope-key.js'
import type { Scope } from './types.js'

const readPackage = createRequire(import.meta.url)
const postcss = readPackage('postcss/package.json').version
const typescript = readPackage('typescript/package.json').version
const playwright = readPackage('playwright/package.json').version
const axe = createRequire(readPackage.resolve('@axe-core/playwright'))(
  'axe-core/package.json',
).version

export function executionScopes(
  config: KrdsConfig,
  theme: string | null,
  baseUrl: string | null,
  browserVersion: string | null,
  ranEngines: ReadonlySet<Engine>,
): Scope[] {
  const scopes: Scope[] = []
  const css = config.css
  const sourceOptions = [
    [...config.sources].sort(),
    [...config.exclude].sort(),
    css,
    [...config.static.navigateFunctions].sort(),
    config.static.placeholderConstantPattern.source,
    theme === null ? null : digest(theme),
  ]
  for (const rule of RULES) {
    if (
      !ranEngines.has(rule.engine) ||
      rule.engine === 'manual' ||
      config.notApplicable.includes(rule.id)
    )
      continue
    const record = (unit: string, settings: unknown, engineVersion: string) => {
      scopes.push({
        ruleId: rule.id,
        revision: rule.revision,
        unit,
        scopeHash: digest([rule.params, rule.appliesTo, rule.scenario, settings]),
        engineVersion,
      })
    }
    if (rule.engine === 'static')
      record('static', sourceOptions, `typescript@${typescript} postcss@${postcss}`)
    if (rule.engine === 'css') record('css', css, `postcss@${postcss}`)
    const runtime = config.runtime
    if (rule.engine !== 'runtime' || !runtime || !baseUrl || !browserVersion) continue
    const version = `playwright@${playwright} chromium@${browserVersion} axe@${axe}`
    const common = [
      baseUrl.replace(/\/+$/, ''),
      runtime.height,
      runtime.ready,
      runtime.maxTabStops,
      runtime.selectors,
    ]
    const check = RUNTIME_RULES.find((r) => r.id === rule.id)
    if (!check) throw new Error('화면 검사 누락: ' + rule.id)
    if (check.scope === 'scenario') {
      const scenario = rule.scenario ? runtime.scenarios[rule.scenario] : null
      record('scenario', [common, runtime.routes, runtime.scenarioViewport, scenario], version)
      continue
    }
    for (const route of runtime.routes) {
      if (route.popup && excludesPopup(rule)) continue
      for (const width of runtime.viewports)
        record(pageUnit(route.path, width), [common, route, width], version)
    }
  }
  return scopes.sort((a, b) => compareText(scopeKey(a), scopeKey(b)))
}
