import ts from 'typescript'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseConfig, CONFIG_FILE } from '../config/parse-config.js'
import { isDate } from '../standards/date.js'
import type { SourceText } from '../engines/types.js'
import type { RouteConfig } from '../config/types.js'
import { collectSources } from './collect-sources.js'

type Entry = {
  path: string
  kind: 'auth' | 'popup' | 'alias' | 'dynamic' | 'exclude'
  example?: string
  reason?: string
  reviewBy?: string
}
const normalize = (path: string) => path.split(/[?#]/)[0]!.replace(/\/+$/, '') || '/'
const valid = (p: unknown): p is string =>
  typeof p === 'string' && p.startsWith('/') && !p.startsWith('//') && !p.includes('\\')
function entries(data: unknown) {
  if (!Array.isArray(data)) throw Error('화면 계획은 배열이어야 한다')
  const result = new Map<string, Entry>()
  for (const row of data) {
    if (
      !row ||
      !valid(row.path) ||
      !['auth', 'popup', 'alias', 'dynamic', 'exclude'].includes(row.kind) ||
      Object.keys(row).some((k) => !['path', 'kind', 'example', 'reason', 'reviewBy'].includes(k))
    )
      throw Error('화면 계획 형식 오류')
    const path = normalize(row.path)
    if (result.has(path)) throw Error('화면 계획 중복 ' + path)
    if (row.kind === 'exclude') {
      if (
        typeof row.reason !== 'string' ||
        !row.reason.trim() ||
        !isDate(row.reviewBy) ||
        'example' in row
      )
        throw Error('제외 사유와 검토 기한 필요')
    } else if (('example' in row && !valid(row.example)) || 'reason' in row || 'reviewBy' in row)
      throw Error('검사 경로 또는 제외 설정 오류')
    result.set(path, row)
  }
  return result
}

export function inventory(
  sources: SourceText[],
  routes: RouteConfig[],
  plan: unknown,
  asOf: string | null,
) {
  const declarations = new Map<string, string[]>()
  const unresolved: string[] = []
  const policies = entries(plan)
  if (
    (asOf !== null && !isDate(asOf)) ||
    (!asOf && [...policies.values()].some((p) => p.kind === 'exclude'))
  )
    throw Error('--as-of YYYY-MM-DD 필요')
  for (const { file, text } of sources) {
    const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
    const location = (node: ts.Node) =>
      file + ':' + (tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1)
    function visit(node: ts.Node, parent: string) {
      let pathNode: ts.Node | null = null
      let prefix = parent
      if (
        ts.isCaseClause(node) &&
        ts.isStringLiteralLike(node.expression) &&
        (valid(node.expression.text) ||
          (node.expression.text === '' &&
            node.parent.clauses.some(
              (c) =>
                ts.isCaseClause(c) &&
                ts.isStringLiteralLike(c.expression) &&
                valid(c.expression.text),
            )))
      )
        pathNode = node.expression
      if (ts.isObjectLiteralExpression(node)) {
        const property = node.properties.find(
          (p) => ts.isPropertyAssignment(p) && p.name.getText(tree).replace(/['"]/g, '') === 'path',
        )
        if (property && ts.isPropertyAssignment(property)) pathNode = property.initializer
      }
      if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = ts.isJsxElement(node) ? node.openingElement : node
        if (tag.tagName.getText(tree) === 'Route') {
          const attr = tag.attributes.properties.find(
            (p) => ts.isJsxAttribute(p) && p.name.getText(tree) === 'path',
          )
          if (attr && ts.isJsxAttribute(attr)) pathNode = attr.initializer ?? attr
        }
      }
      if (pathNode) {
        if (ts.isCaseClause(node) && ts.isStringLiteralLike(pathNode) && pathNode.text === '')
          pathNode = ts.factory.createStringLiteral('/')
        const expr = ts.isJsxExpression(pathNode) ? pathNode.expression : pathNode
        if (expr && ts.isStringLiteralLike(expr) && !expr.text.startsWith('//')) {
          const literal = expr.text
          if (
            !literal.startsWith('/') &&
            !parent &&
            !ts.isJsxElement(node) &&
            !ts.isJsxSelfClosingElement(node)
          )
            unresolved.push(location(node))
          else {
            prefix = normalize(literal.startsWith('/') ? literal : parent + '/' + literal)
            const locations = declarations.get(prefix) ?? []
            locations.push(location(node))
            declarations.set(prefix, locations)
          }
        } else unresolved.push(location(node))
      }
      ts.forEachChild(node, (n) => visit(n, prefix))
    }
    visit(tree, '')
  }
  const rows = [
    ...new Set([
      ...declarations.keys(),
      ...routes.map((r) => normalize(r.path)),
      ...policies.keys(),
    ]),
  ]
    .sort()
    .map((path) => {
      const policy = policies.get(path)
      const locations = (declarations.get(path) ?? []).sort()
      const matches = routes.filter((r) =>
        policy?.example ? r.path === policy.example : normalize(r.path) === path,
      )
      const issues: string[] = []
      const pattern = /[:*]/.test(path)
      if (locations.length > 1) issues.push('duplicate-definition')
      if (new Set(matches.map((m) => m.path)).size !== matches.length)
        issues.push('duplicate-route')
      if (policy?.kind === 'exclude') {
        if (policy.reviewBy! < asOf!) issues.push('expired')
        if (matches.length) issues.push('excluded-but-configured')
      } else {
        if (!matches.length) issues.push('missing')
        if (pattern && !policy?.example) issues.push('dynamic-example')
        if (policy?.kind === 'popup' && matches.some((m) => !m.popup)) issues.push('popup-mismatch')
      }
      let kind = policy?.kind ?? 'page'
      if (!policy && pattern) kind = 'dynamic'
      if (!policy && matches.some((m) => m.popup)) kind = 'popup'
      return {
        path,
        kind,
        locations,
        configured: matches.map((m) => m.path).sort(),
        reason: policy?.reason ?? null,
        reviewBy: policy?.reviewBy ?? null,
        issues,
      }
    })
  return {
    asOf,
    rows,
    unresolved: unresolved.sort(),
    summary: {
      declared: declarations.size,
      configured: routes.length,
      missing: rows.filter((r) => r.issues.includes('missing')).length,
      excluded: rows.filter((r) => r.kind === 'exclude').length,
      unresolved: unresolved.length,
    },
    ready: rows.length > 0 && !unresolved.length && rows.every((r) => !r.issues.length),
  }
}

export async function routeReport(target: string, plan: string | null, asOf: string | null) {
  const config = parseConfig(await readFile(join(target, CONFIG_FILE), 'utf8'))
  const report = inventory(
    await collectSources(target, config),
    config.runtime?.routes ?? [],
    plan ? JSON.parse(await readFile(plan, 'utf8')) : [],
    asOf,
  )
  const lines = report.rows.map(
    (r) =>
      '- ' +
      r.path +
      ' (' +
      r.kind +
      ') ' +
      r.issues.join(', ') +
      ' ' +
      r.locations.join(', ') +
      (r.reason ? ' ' + r.reason + ' ~ ' + r.reviewBy : ''),
  )
  return {
    data: report,
    markdown:
      [
        '# 화면 검사 범위',
        '선언 ' +
          report.summary.declared +
          ' · 등록 ' +
          report.summary.configured +
          ' · 누락 ' +
          report.summary.missing +
          ' · 제외 ' +
          report.summary.excluded +
          ' · 경로 확인 ' +
          report.summary.unresolved,
        ...lines,
        ...report.unresolved.map((v) => '- 경로 확인 필요 ' + v),
      ].join('\n') + '\n',
    blocked: !report.ready,
  }
}
