import { createHash } from 'node:crypto'
import { DOCUMENTS } from './basis.js'
import { CATALOG_VERSION, RULES, RETIRED_RULES } from './rules.js'
import type { Rule } from './types.js'
import { compareText } from '../engines/compare.js'

export const digest = (data: unknown) =>
  createHash('sha256').update(JSON.stringify(data)).digest('hex')

export function catalogInfo(rules: readonly Rule[]) {
  const sorted = [...rules].sort((a, b) => compareText(a.id, b.id))
  const retired = [...RETIRED_RULES].sort((a, b) => compareText(a.id, b.id))
  return {
    version: CATALOG_VERSION,
    hash: digest([DOCUMENTS, sorted, retired]),
    documents: DOCUMENTS,
    retired,
  }
}

export const MANIFEST = {
  ...catalogInfo(RULES),
  rules: [...RULES].sort((a, b) => compareText(a.id, b.id)),
}
