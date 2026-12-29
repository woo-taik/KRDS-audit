import { describe, expect, it } from 'vitest'
import { parseBaseline, serializeBaseline } from './baseline.js'

describe('parseBaseline', () => {
  it('판 1의 식별자 목록을 읽는다', () => {
    expect(parseBaseline('{"version":1,"fingerprints":["b","a"]}')).toEqual({
      version: 1,
      fingerprints: ['b', 'a'],
    })
  })

  it.each([
    ['not json', /JSON/],
    ['[]', /객체/],
    ['{"version":2,"fingerprints":[]}', /version/],
    ['{"version":1}', /fingerprints/],
    ['{"version":1,"fingerprints":[1]}', /fingerprints/],
  ])('틀리면 까닭을 담아 던진다: %s', (text, reason) => {
    expect(() => parseBaseline(text)).toThrow(reason)
  })
})

describe('serializeBaseline', () => {
  it('정렬·중복 제거한 2칸 들여쓰기 JSON에 끝 줄바꿈이다', () => {
    expect(serializeBaseline(['b', 'a', 'b'])).toBe(
      '{\n  "version": 1,\n  "fingerprints": [\n    "a",\n    "b"\n  ]\n}\n',
    )
  })

  it('비어도 같은 모양이다', () => {
    expect(serializeBaseline([])).toBe('{\n  "version": 1,\n  "fingerprints": []\n}\n')
  })

  it('읽은 것을 다시 쓰면 같다', () => {
    const text = serializeBaseline(['c', 'a'])

    const parsed = parseBaseline(text)
    if (parsed.version !== 1) throw new Error()
    expect(serializeBaseline(parsed.fingerprints)).toBe(text)
  })
})

describe('기준선 v2', () => {
  const unit = {
    ruleId: 'krds/gov-banner',
    unit: 'scenario',
    scopeHash: 'a'.repeat(64),
    revision: 1,
    engineVersion: 'x',
    fingerprints: ['b'.repeat(16)],
  }
  const baseline = {
    version: 2 as const,
    target: 't',
    catalogVersion: '1',
    catalogHash: 'a'.repeat(64),
    units: [unit],
  }
  it('저장하고 다시 읽어도 같다', () =>
    expect(parseBaseline(serializeBaseline(baseline))).toEqual(baseline))
  it.each([
    [unit, unit],
    [{ ...unit, revision: 0 }],
    [{ ...unit, scopeHash: 'x' }],
    [{ ...unit, fingerprints: ['typo'] }],
    [],
  ])('잘못된 범위 거부 %j', (...units) =>
    expect(() => parseBaseline(JSON.stringify({ ...baseline, units }))).toThrow(),
  )
})
