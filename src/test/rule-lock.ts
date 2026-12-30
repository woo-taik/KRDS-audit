import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import type { Rule } from '../catalog/types.js'

export const lockPath = 'standards/rule-lock.json'
type Entry = { revision: number; hash: string }
type Lock = { version: string; rules: Record<string, Entry>; retired: string[] }
type Catalog = {
  version: string
  rules: readonly Rule[]
  retired: readonly { id: string }[]
  axeGroups: Readonly<Record<string, readonly string[]>>
  axeRemainder: unknown
}

const read = (file: string) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n')

export function ruleLock(catalog: Catalog): Lock {
  const rules: Record<string, Entry> = {}
  for (const rule of catalog.rules) {
    const {
      id,
      revision,
      engine,
      params,
      level,
      appliesTo,
      scenario,
      excludePopup,
      internalSelectorRequired,
    } = rule
    const inputs: unknown[] = [
      engine,
      params,
      level,
      appliesTo,
      scenario,
      excludePopup ?? false,
      internalSelectorRequired ?? false,
    ]
    if (engine === 'manual') inputs.push(rule.review, rule.evidence)
    else {
      const file = 'src/engines/' + engine + '/rules/' + id.slice(5) + '.ts'
      const group = catalog.axeGroups[id]
      if (!group || existsSync(file)) inputs.push(read(file))
      if (group || id === 'krds/axe-aria') {
        inputs.push(read('src/engines/runtime/axe.ts'))
        inputs.push(group ?? [catalog.axeGroups, catalog.axeRemainder])
      }
      if (appliesTo === 'zoom') inputs.push(read('src/engines/runtime/zoom.ts'))
    }
    rules[id] = {
      revision,
      hash: createHash('sha256').update(JSON.stringify(inputs)).digest('hex'),
    }
  }
  return { version: catalog.version, rules, retired: catalog.retired.map((r) => r.id).sort() }
}

export function changes(previous: Lock, current: Lock) {
  const errors: string[] = []
  for (const id of previous.retired) {
    if (!current.retired.includes(id) || current.rules[id]) errors.push(id + ' 폐지 이력 유지 필요')
  }
  for (const [id, old] of Object.entries(previous.rules)) {
    const next = current.rules[id]
    if (!next) {
      if (!current.retired.includes(id)) errors.push(id + ' 폐지 기록 누락')
    } else if (next.revision < old.revision) errors.push(id + ' revision 역행')
    else if (next.hash !== old.hash && next.revision === old.revision)
      errors.push(id + ' 판정 변경 시 revision 증가 필요')
  }
  if (previous.version === current.version && JSON.stringify(previous) !== JSON.stringify(current))
    errors.push('CATALOG_VERSION 변경 필요')
  return errors
}

export function checkBase(current: Lock) {
  const base = process.env.KRDS_RULE_BASE || 'HEAD'
  if (/^0{40}$/.test(base)) return []
  if (base !== 'HEAD' && !/^[a-f0-9]{40}$/.test(base))
    throw new Error('KRDS_RULE_BASE는 전체 커밋 ID여야 한다')
  const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' })
  // 처음 도입하는 커밋의 부모에는 잠금 파일이 없다.
  if (!git('ls-tree', '--name-only', base, '--', lockPath).trim()) return []
  return changes(JSON.parse(git('show', base + ':' + lockPath)), current)
}

export function checkFixtures(rules: readonly Rule[]) {
  const errors: string[] = []
  for (const rule of rules) {
    if (rule.engine === 'manual') continue
    for (const kind of ['pass', 'fail']) {
      const path = 'fixtures/' + rule.engine + '/' + rule.id.slice(5) + '/' + kind
      if (rule.engine === 'runtime') {
        const file = path + '/fixture.json'
        if (!existsSync(file)) {
          errors.push(file + ' 누락')
          continue
        }
        const fixture = JSON.parse(read(file))
        for (const route of fixture.routes ?? []) {
          const page = new URL(route.path, 'http://fixture').pathname.slice(1) || 'index'
          const html = path + '/' + page + '.html'
          if (!existsSync(html) || !read(html).trim()) errors.push(html + ' 누락 또는 빈 화면')
        }
        if (
          !fixture.routes?.length ||
          !Array.isArray(fixture.expect) ||
          (kind === 'pass') !== (fixture.expect.length === 0)
        )
          errors.push(file + ' 경로 또는 기대값 오류')
      } else {
        const file = path + (rule.engine === 'css' ? '.css' : '.tsx')
        if (!existsSync(file)) {
          errors.push(file + ' 누락')
          continue
        }
        const text = read(file)
        if (!text.trim() || text.includes('✗') !== (kind === 'fail'))
          errors.push(file + ' 예제 또는 위반 표시 오류')
      }
    }
  }
  return errors
}
