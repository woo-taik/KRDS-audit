import { afterEach, expect, it, vi } from 'vitest'
import type { Page } from 'playwright'
import { TEST_RUNTIME_CONFIG } from '../../../test/runtime-config.js'
import type { RuntimeRule } from '../types.js'
import { fieldRelations } from './field-relations.js'
import { contrastControls } from './contrast-controls.js'
import { structureStatus } from './structure-status.js'
import { keyboardModal } from './keyboard-modal.js'
import { textReflow } from './text-reflow.js'

afterEach(() => vi.unstubAllGlobals())

// 브라우저에서 재현하기 어려운 치수 경계와 요소 교체 시점을 고정한다.
function setup() {
  const element = (id: string, attrs: Record<string, string> = {}) => ({
    id,
    tagName: 'DIV',
    tabIndex: 0,
    isConnected: true,
    visible: true,
    labels: [] as { checkVisibility: () => boolean; textContent: string }[],
    textContent: id,
    checkVisibility() {
      return this.visible
    },
    childNodes: [{ nodeType: 3, textContent: id }],
    getAttribute: (name: string) => attrs[name] ?? null,
    hasAttribute: (name: string) => name in attrs,
    matches: (selector: string) => selector.includes('[role=' + attrs.role + ']'),
    closest: () => null,
    contains: () => false,
    scrollWidth: 100,
    clientWidth: 100,
    scrollHeight: 24,
    clientHeight: 24,
    overflowX: 'hidden',
    overflowY: 'clip',
    fontSize: '16px',
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      right: 40,
      bottom: 40,
      width: 40,
      height: 40,
    }),
  })
  const nodes: ReturnType<typeof element>[] = []
  const root = Object.assign(element('root'), {
    style: {
      setProperty: (_name: string, size: string) => {
        root.fontSize = size
      },
    },
  })
  const document = {
    documentElement: root,
    fonts: { ready: Promise.resolve() },
    body: element('body'),
    activeElement: null as null | ReturnType<typeof element>,
    querySelectorAll: () => nodes,
    getElementById: (id: string) => nodes.find((n) => n.id === id) ?? null,
    elementFromPoint: () => root,
  }
  vi.stubGlobal('window', {
    __krds: { selector: (n: typeof root) => '#' + n.id, visible: (n: typeof root) => n.visible },
  })
  vi.stubGlobal('document', document)
  vi.stubGlobal('getComputedStyle', (e: unknown) => e)
  vi.stubGlobal('innerHeight', 600)
  vi.stubGlobal('innerWidth', 800)
  const locator = {
    filter: () => locator,
    last: () => locator,
    first: () => locator,
    isVisible: () => false,
  }
  const page = {
    evaluate: <T, A>(fn: (arg: A) => T, arg: A) => fn(arg),
    evaluateHandle: <T>(fn: () => T) => {
      const value = fn()
      return { evaluate: <R>(read: (v: T) => R) => read(value) }
    },
    emulateMedia: () => {},
    locator: () => locator,
    keyboard: { press: () => {} },
  }
  const notes: string[] = []
  async function run(rule: RuntimeRule) {
    if (rule.scope !== 'page') throw Error('페이지 규칙 필요')
    return rule.check({
      page: page as unknown as Page,
      route: '/',
      popup: false,
      ready: null,
      viewport: 800,
      config: { ...TEST_RUNTIME_CONFIG, maxTabStops: 1 },
      defer: (selector, detail) => notes.push(selector + ' ' + detail),
    })
  }
  return { nodes, element, root, document, page, run, notes }
}

it('표시 중인 레이블과 여러 오류 참조를 구분한다', async () => {
  const { nodes, element, run, notes } = setup()
  const input = element('field', {
    'aria-labelledby': 'name',
    'aria-invalid': 'true',
    'aria-errormessage': 'err missing',
  })
  nodes.push(input, element('err'), element('name'))
  expect(await run(fieldRelations)).toMatchObject([
    { selector: '#field', snippet: '연결 대상 없음 missing' },
  ])
  expect(notes.some((n) => n.startsWith('#field '))).toBe(false)
  nodes[2]!.visible = false
  const invalid = element('invalid', { 'aria-invalid': 'true', 'aria-describedby': 'err' })
  nodes.push(invalid)
  await run(fieldRelations)
  expect(notes.some((n) => n.startsWith('#field '))).toBe(true)
  expect(notes.some((n) => n.startsWith('#invalid 오류'))).toBe(false)
})
it('강제 색상에서 사라진 것과 재생성된 요소를 구별한다', async () => {
  const { nodes, element, run, notes, page } = setup()
  await run(contrastControls)
  nodes.push(element('same'), element('removed'), element('hidden'))
  page.emulateMedia = () => {
    nodes[1]!.isConnected = false
    nodes[2]!.visible = false
  }
  expect(await run(contrastControls)).toEqual([expect.objectContaining({ selector: '#hidden' })])
  expect(notes.join(' ')).toContain('교체')
})
it('확대 전부터 잘린 요소는 제외하고 새 가로·세로 잘림과 가림을 구별한다', async () => {
  const { nodes, element, root, run, notes } = setup()
  const old = element('old')
  old.scrollWidth++
  const x = element('x'),
    y = element('y')
  nodes.push(old, x, y)
  root.style.setProperty = () => {
    x.scrollWidth++
    y.scrollHeight++
    root.scrollWidth++
  }
  expect((await run(textReflow)).map((f) => f.selector)).toEqual(['#x', '#y'])
  expect(notes.join(' ')).toMatch(/크기 변경.*가림.*가로 스크롤/)
})
it('유효하지 않은 제목 수준과 알림만 검출하며 위계 건너뜀은 보류한다', async () => {
  const { nodes, element, run, notes } = setup()
  nodes.push(
    element('bad', { role: 'heading', 'aria-level': '0' }),
    element('status', { role: 'status', 'aria-live': 'off' }),
    element('alert', { 'aria-live': 'urgent' }),
    element('late', { role: 'heading', 'aria-level': '3' }),
  )
  nodes.push({ ...element('hidden'), visible: false })
  expect((await run(structureStatus)).map((f) => f.selector)).toEqual(['#bad', '#alert'])
  expect(notes.join(' ')).toMatch(/상태.*제목.*본문/)
})
it('Tab 경로 밖의 컨트롤과 화면 밖 초점은 검토로 남긴다', async () => {
  const { nodes, element, document, run, notes } = setup()
  const button = element('custom', { role: 'button' })
  button.tabIndex = -1
  nodes.push(button)
  document.activeElement = element('outside')
  document.activeElement.getBoundingClientRect = () => ({
    left: 800,
    top: 0,
    right: 840,
    bottom: 40,
    width: 40,
    height: 40,
  })
  expect(await run(keyboardModal)).toEqual([])
  expect(notes.join(' ')).toMatch(/진입.*가시성.*한도/)
})
