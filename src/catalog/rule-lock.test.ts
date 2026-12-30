import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { MANIFEST } from './manifest.js'
import { ruleLock, lockPath, checkBase, changes, checkFixtures } from '../test/rule-lock.js'

const current = ruleLock(MANIFEST)
it('저장한 판정 기록과 Git 기준판 양쪽에서 개정 누락을 차단한다', () => {
  const saved = JSON.parse(readFileSync(lockPath, 'utf8'))
  expect([...changes(saved, current), ...checkBase(current)]).toEqual([])
  expect(current, '판정 검토 후 pnpm rules:record 실행').toEqual(saved)
})
it('모든 자동 규칙에 정상과 위반 예제가 있다', () => {
  expect(checkFixtures(MANIFEST.rules)).toEqual([])
  expect(
    checkFixtures([{ ...MANIFEST.rules[0]!, id: 'krds/missing', engine: 'static' }]),
  ).toHaveLength(2)
})
it('설명 변경은 허용하고 판정 수치 변경은 규칙과 카탈로그 개정을 요구한다', () => {
  const rules = MANIFEST.rules.map((rule) => ({ ...rule, title: '새 설명' }))
  expect(ruleLock({ ...MANIFEST, rules })).toEqual(current)
  const next = ruleLock({
    ...MANIFEST,
    rules: rules.map((r) => (r.id === 'krds/min-font-size' ? { ...r, params: { minPx: 14 } } : r)),
  })
  expect(changes(current, next)).toEqual([
    'krds/min-font-size 판정 변경 시 revision 증가 필요',
    'CATALOG_VERSION 변경 필요',
  ])
  next.rules['krds/min-font-size']!.revision++
  expect(changes(current, next)).toEqual(['CATALOG_VERSION 변경 필요'])
  next.version = 'next'
  expect(changes(current, next)).toEqual([])
})
it('개정번호 역행과 폐지 기록 누락을 막는다', () => {
  const next = structuredClone(current)
  next.version = 'next'
  next.rules['krds/min-font-size']!.revision--
  delete next.rules['krds/contrast']
  expect(changes(current, next)).toEqual([
    'krds/contrast 폐지 기록 누락',
    'krds/min-font-size revision 역행',
  ])
  next.retired.push('krds/contrast')
  expect(changes(next, current)).toContain('krds/contrast 폐지 이력 유지 필요')
})
