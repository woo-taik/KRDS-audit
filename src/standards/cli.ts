#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'
import { MANIFEST } from '../catalog/manifest.js'
import {
  validateCatalog,
  validateSources,
  validateRetirements,
} from '../catalog/validate-catalog.js'
import { parseRecords } from './records.js'
import { diff } from './diff.js'
import { recordHistory, verifyHistory } from './history.js'
import { status } from './status.js'

const read = (path: string) => parseRecords(readFileSync(path, 'utf8'))
const json = (v: unknown) => JSON.stringify(v, null, 2) + '\n'

function run(command: string, args: string[]) {
  const issues = [
    ...validateCatalog(MANIFEST.rules),
    ...validateSources(),
    ...validateRetirements(MANIFEST.rules, MANIFEST.retired),
  ]
  if (issues.length) throw new Error(json(issues))
  if (args[0] === '--') args.shift()
  const [a, b, c] = args
  if (command === 'build' && !args.length) {
    writeFileSync(new URL('../catalog/manifest.json', import.meta.url), json(MANIFEST))
    return
  }
  if (
    command === 'record' &&
    a === '--as-of' &&
    b &&
    c === '--reason' &&
    args[3] &&
    args.length === 4
  )
    return process.stdout.write(json(recordHistory('.', b, args[3])))
  if (command === 'history' && !args.length) return process.stdout.write(json(verifyHistory('.')))
  if (command === 'catalog' && !args.length) return process.stdout.write(json(MANIFEST))
  if (command === 'diff' && a && b && args.length === 2)
    return process.stdout.write(json(diff(read(a), read(b))))
  if (command === 'status' && a === '--as-of' && b && args.length <= 3) {
    const result = status(read(c ?? 'standards.json'), b)
    process.stdout.write(json(result))
    if (result.documents.some((d) => d.alerts.some((s) => s !== 'scheduled'))) process.exitCode = 1
    return
  }
  throw new Error(
    'diff <이전.json> <후보.json> | status --as-of YYYY-MM-DD [목록.json] | catalog | history | record --as-of YYYY-MM-DD --reason 변경사유',
  )
}
try {
  run(process.argv[2] ?? '', process.argv.slice(3))
} catch (error) {
  process.stderr.write((error as Error).message + '\n')
  process.exitCode = 2
}
