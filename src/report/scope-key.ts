import type { Scope } from './types.js'

export const pageUnit = (path: string, width: number) => JSON.stringify([path, width])
export const scopeKey = (s: Pick<Scope, 'ruleId' | 'unit'>) => JSON.stringify([s.ruleId, s.unit])
