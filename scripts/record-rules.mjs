import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { MANIFEST } from '../dist/catalog/manifest.js'
import { ruleLock, lockPath, checkBase, changes, checkFixtures } from '../src/test/rule-lock.ts'

const current = ruleLock(MANIFEST)
const errors = [...checkBase(current), ...checkFixtures(MANIFEST.rules)]
if (existsSync(lockPath))
  errors.push(...changes(JSON.parse(readFileSync(lockPath, 'utf8')), current))
if (errors.length) throw new Error([...new Set(errors)].join('\n'))
mkdirSync('standards', { recursive: true })
writeFileSync(lockPath, JSON.stringify(current, null, 2) + '\n')
