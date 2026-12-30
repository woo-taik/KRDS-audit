import { RUNTIME_RULES } from './runtime-rules.js'
import type { ReviewNote } from './types.js'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Browser } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { RuntimeConfig } from '../../config/types.js'
import { TEST_RUNTIME_CONFIG } from '../../test/runtime-config.js'
import { serveFixture, type FixtureServer } from '../../test/serve-fixture.js'
import type { PageFinding } from '../types.js'
import { RuntimeCheckError, runRuntime } from './run-runtime.js'
import type { RuntimeRule } from './types.js'

let browser: Browser
let server: FixtureServer
let dir: string

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'krds-runtime-'))
  mkdirSync(dir, { recursive: true })
  for (const name of ['index', 'pop']) {
    writeFileSync(
      join(dir, `${name}.html`),
      `<!doctype html><html><body><p id="${name}">${name}</p></body></html>`,
    )
  }
  // SPA처럼 load 뒤에 그린다.
  writeFileSync(
    join(dir, 'late.html'),
    `<!doctype html><html><body><script>setTimeout(() => { document.body.innerHTML = '<main id="app">ready</main>' }, 300)</script></body></html>`,
  )
  server = await serveFixture(dir)
  browser = await chromium.launch()
})

afterAll(async () => {
  try {
    await browser?.close()
  } finally {
    await server?.close()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

const CONFIG: RuntimeConfig = {
  ...TEST_RUNTIME_CONFIG,
  routes: [
    { path: '/pop', popup: true, ready: null },
    { path: '/', popup: false, ready: null },
  ],
  viewports: [360, 1280],
  scenarioViewport: 1280,
  height: 700,
}

const finding = (route: string, viewport: number, selector: string): PageFinding => ({
  ruleId: 'krds/contrast',
  route,
  viewport,
  selector,
  snippet: 's',
})

describe('runRuntime', { timeout: 60_000 }, () => {
  it('페이지 규칙은 경로 × 폭마다 고정한 환경에서 돈다', async () => {
    const seen: unknown[] = []
    const probe: RuntimeRule = {
      id: 'krds/contrast',
      scope: 'page',
      check: async ({ page, route, popup, viewport }) => {
        seen.push({
          route,
          popup,
          viewport,
          env: await page.evaluate(() => ({
            width: innerWidth,
            height: innerHeight,
            dpr: devicePixelRatio,
            lang: navigator.language,
            zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
            text: document.body.textContent,
          })),
        })
        return []
      },
    }

    await runRuntime({ baseUrl: server.baseUrl, config: CONFIG, rules: [probe], browser })

    const env = (width: number, text: string) => ({
      width,
      height: 700,
      dpr: 1,
      lang: 'ko-KR',
      zone: 'Asia/Seoul',
      reduced: false,
      text,
    })
    expect(seen).toEqual(
      expect.arrayContaining([
        { route: '/pop', popup: true, viewport: 360, env: env(360, 'pop') },
        { route: '/pop', popup: true, viewport: 1280, env: env(1280, 'pop') },
        { route: '/', popup: false, viewport: 360, env: env(360, 'index') },
        { route: '/', popup: false, viewport: 1280, env: env(1280, 'index') },
      ]),
    )
    expect(seen).toHaveLength(4)
  })

  it('시나리오 규칙은 scenarioViewport에서 한 번 돌고, 연 페이지끼리 저장소를 나눈다', async () => {
    const seen: unknown[] = []
    const probe: RuntimeRule = {
      id: 'krds/zoom-persists',
      scope: 'scenario',
      check: async ({ open, viewport }) => {
        const first = await open('/')
        await first.evaluate(() => localStorage.setItem('k', 'v'))
        const second = await open('/pop', { reducedMotion: 'reduce' })
        seen.push({
          viewport,
          width: await second.evaluate(() => innerWidth),
          stored: await second.evaluate(() => localStorage.getItem('k')),
          reduced: await second.evaluate(
            () => matchMedia('(prefers-reduced-motion: reduce)').matches,
          ),
        })
        return []
      },
    }

    await runRuntime({ baseUrl: `${server.baseUrl}/`, config: CONFIG, rules: [probe], browser })

    expect(seen).toEqual([{ viewport: 1280, width: 1280, stored: 'v', reduced: true }])
  })

  it('결과는 경로·폭·셀렉터·규칙 ID 순이다', async () => {
    const scatter: RuntimeRule = {
      id: 'krds/contrast',
      scope: 'page',
      check: async ({ route, viewport }) => [
        finding(route, viewport, 'b'),
        finding(route, viewport, 'a'),
      ],
    }

    const findings = await runRuntime({
      baseUrl: server.baseUrl,
      config: CONFIG,
      rules: [scatter],
      browser,
    })

    expect(findings.map((f) => `${f.route} ${f.viewport} ${f.selector}`)).toEqual([
      '/ 360 a',
      '/ 360 b',
      '/ 1280 a',
      '/ 1280 b',
      '/pop 360 a',
      '/pop 360 b',
      '/pop 1280 a',
      '/pop 1280 b',
    ])
  })
})

describe('runRuntime의 ready', { timeout: 60_000 }, () => {
  const probeText = (): { rule: RuntimeRule; seen: string[] } => {
    const seen: string[] = []
    return {
      seen,
      rule: {
        id: 'krds/contrast',
        scope: 'page',
        check: async ({ page }) => {
          seen.push(await page.evaluate(() => document.getElementById('app')?.textContent ?? ''))
          return []
        },
      },
    }
  }

  const lateConfig = (ready: string | null): RuntimeConfig => ({
    ...CONFIG,
    routes: [{ path: '/late', popup: false, ready: null }],
    viewports: [1280],
    ready,
  })

  it('ready가 있으면 그 요소가 보일 때까지 기다린 뒤 잰다', async () => {
    const { rule, seen } = probeText()

    await runRuntime({
      baseUrl: server.baseUrl,
      config: lateConfig('#app'),
      rules: [rule],
      browser,
    })

    expect(seen).toEqual(['ready'])
  })

  it('ready가 없으면 load까지만 기다린다 — 늦게 그리는 화면은 비어 있다', async () => {
    const { rule, seen } = probeText()

    await runRuntime({ baseUrl: server.baseUrl, config: lateConfig(null), rules: [rule], browser })

    expect(seen).toEqual([''])
  })
})

describe('runRuntime의 경로별 ready와 실패', { timeout: 60_000 }, () => {
  it('경로에 적은 ready가 전역 값보다 먼저다', async () => {
    const seen: string[] = []
    const probe: RuntimeRule = {
      id: 'krds/contrast',
      scope: 'page',
      check: async ({ page, ready }) => {
        seen.push(
          `${ready} ${await page.evaluate(() => document.getElementById('app')?.textContent ?? '')}`,
        )
        return []
      },
    }

    await runRuntime({
      baseUrl: server.baseUrl,
      config: {
        ...CONFIG,
        routes: [{ path: '/late', popup: false, ready: '#app' }],
        viewports: [1280],
        ready: null,
      },
      rules: [probe],
      browser,
    })

    expect(seen).toEqual(['#app ready'])
  })

  it('규칙을 돌리지 못하면 규칙 ID와 자리를 단 RuntimeCheckError로 멈춘다', async () => {
    const broken: RuntimeRule = {
      id: 'krds/skip-link',
      scope: 'page',
      check: async () => {
        throw new Error('boom')
      },
    }

    const run = runRuntime({
      baseUrl: server.baseUrl,
      config: { ...CONFIG, routes: [{ path: '/', popup: false, ready: null }], viewports: [360] },
      rules: [broken],
      browser,
    })

    await expect(run).rejects.toBeInstanceOf(RuntimeCheckError)
    await expect(run).rejects.toThrow(/krds\/skip-link.*\/ @360px.*boom/)
  })

  it('준비 셀렉터가 timeout 안에 안 보여도 RuntimeCheckError다', async () => {
    const probe: RuntimeRule = { id: 'krds/contrast', scope: 'page', check: async () => [] }

    await expect(
      runRuntime({
        baseUrl: server.baseUrl,
        config: {
          ...CONFIG,
          routes: [{ path: '/', popup: false, ready: '#never' }],
          viewports: [360],
          timeout: 500,
        },
        rules: [probe],
        browser,
      }),
    ).rejects.toBeInstanceOf(RuntimeCheckError)
  })
})
it('팝업 제외 규칙은 해당 경로를 열지 않는다', async () => {
  for (const id of ['krds/gov-banner', 'krds/search-on-every-screen'] as const) {
    const seen: string[] = []
    const rule: RuntimeRule = {
      id,
      scope: 'page',
      check: async ({ route }) => {
        seen.push(route)
        return []
      },
    }
    await runRuntime({
      baseUrl: server.baseUrl,
      browser,
      config: {
        ...CONFIG,
        routes: [
          { path: '/does-not-exist', popup: true, ready: null },
          { path: '/', popup: false, ready: null },
        ],
      },
      rules: [rule],
    })
    expect(seen).toEqual(['/', '/'])
  }
})
it('숨겨진 첫 후보, 비활성 후보를 건너뛰고 검색 동작과 보류를 구별한다', async () => {
  writeFileSync(
    join(dir, 'entry.html'),
    '<button hidden class="entry">숨김</button><button disabled>불가</button><button class="entry" onclick="document.querySelector(\'input\').hidden=false">열기</button><input hidden>',
  )
  const check = async (searchReady: string) => {
    const notes: ReviewNote[] = []
    const config = {
      ...TEST_RUNTIME_CONFIG,
      timeout: 1500,
      routes: [{ path: '/entry', ready: null, popup: false }],
      selectors: {
        ...TEST_RUNTIME_CONFIG.selectors,
        search: ['[disabled]', '.entry'],
        searchReady,
      },
    }
    const findings = await runRuntime({
      browser,
      baseUrl: server.baseUrl,
      config,
      rules: RUNTIME_RULES.filter((r) => r.id === 'krds/search-on-every-screen'),
      notes,
    })
    expect(findings).toEqual([])
    return notes
  }
  expect(await check('input')).toEqual([])
  expect(await check('#absent')).toMatchObject([{ kind: 'review' }])
}, 30000)

it('모달 실행과 복귀, 레이블·오류·제목·알림 보류를 실제 화면에서 구별한다', async () => {
  writeFileSync(
    join(dir, 'extra.html'),
    `<main><h3>제목</h3><div role="status" aria-live="off">메시지</div>
 <button id="open" onclick="document.querySelector('dialog').showModal()">열기</button>
 <dialog><button onkeydown="if(event.key==='Tab')event.preventDefault()">안내</button></dialog>
 <input id="unlabeled" aria-label="제목" aria-invalid="true"><p style="width:3000px">내용</p></main>`,
  )
  const notes: ReviewNote[] = []
  const config = {
    ...TEST_RUNTIME_CONFIG,
    routes: [{ path: '/extra', ready: null, popup: false }],
    selectors: { ...TEST_RUNTIME_CONFIG.selectors, modalTrigger: '#open' },
  }
  const rules = RUNTIME_RULES.filter((r) =>
    [
      'krds/keyboard-modal',
      'krds/field-relations',
      'krds/structure-status',
      'krds/text-reflow',
    ].includes(r.id),
  )
  expect(await runRuntime({ browser, baseUrl: server.baseUrl, config, rules, notes })).toEqual([])
  expect(notes.map((n) => n.detail).join(' ')).toMatch(/레이블.*오류/)
  expect(notes.map((n) => n.detail).join(' ')).toMatch(/제목.*상태/)
  expect(notes.some((n) => n.detail.includes('가로 스크롤'))).toBe(true)
  expect(notes.some((n) => n.ruleId === 'krds/keyboard-modal')).toBe(false)
}, 30000)
