import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { it, expect } from 'vitest'
import { chromium } from 'playwright'
import { TEST_RUNTIME_CONFIG } from '../../test/runtime-config.js'
import { runRuntime } from './run-runtime.js'
import type { RuntimeRule } from './types.js'

async function start(server: Server) {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return 'http://127.0.0.1:' + (server.address() as AddressInfo).port
}

it('하위 경로의 앱 주소를 안내하고 지정한 경로 아래에서 화면을 연다', async () => {
  const app = createServer((req, res) => {
    if (req.url === '/') return res.writeHead(302, { location: '/portal/' }).end()
    if (req.url === '/login')
      return res.writeHead(302, { location: '/portal/?token=private' }).end()
    res.writeHead(200, { 'content-type': 'text/html' }).end('<main>ok</main>')
  })
  const origin = await start(app)
  const browser = await chromium.launch()
  const visited: string[] = []
  const inspect = (baseUrl: string, paths: string[]) =>
    runRuntime({
      baseUrl,
      browser,
      config: {
        ...TEST_RUNTIME_CONFIG,
        routes: paths.map((path) => ({ path, popup: false, ready: null })),
      },
      rules: [
        {
          id: 'krds/contrast',
          scope: 'page',
          check: async ({ page }) => {
            visited.push(page.url())
            return []
          },
        },
      ],
    })
  try {
    await expect(inspect(origin, ['/'])).rejects.toThrow('--url ' + origin + '/portal')
    await expect(inspect(origin, ['/login'])).rejects.toThrow(/최종 화면 경로 필요$/)
    await inspect(origin + '/portal/', ['/', '/search'])
    expect(visited).toEqual([origin + '/portal/', origin + '/portal/search'])
  } finally {
    await browser.close()
    app.close()
  }
}, 60000)

it('다른 포트의 요청과 이동, 연속 리다이렉트, 팝업, 웹소켓을 차단한다', async () => {
  let received = 0
  const external = createServer((_req, res) => {
    received++
    res.end('outside')
  })
  external.on('upgrade', (_req, socket) => {
    received++
    socket.destroy()
  })
  const outside = await start(external)
  const app = createServer((req, res) => {
    if (req.url === '/moved') {
      res.writeHead(302, { location: '/' }).end()
      return
    }
    if (req.url === '/redirect') {
      res.writeHead(302, { location: outside }).end()
      return
    }
    if (req.url === '/chain') {
      res.writeHead(302, { location: '/redirect' }).end()
      return
    }
    res.writeHead(200, { 'content-type': 'text/html' }).end('<main>ok</main>')
  })
  const baseUrl = await start(app)
  const browser = await chromium.launch()
  try {
    for (const mode of ['moved', 'resource', 'redirect', 'chain', 'popup', 'socket', 'navigate']) {
      const rule: RuntimeRule = {
        id: 'krds/contrast',
        scope: 'page',
        check: async ({ page }) => {
          const target = outside
          if (mode === 'moved') await page.goto(baseUrl + '/moved')
          else if (mode === 'navigate') await page.goto(target)
          else if (mode === 'chain') await page.goto(baseUrl + '/chain')
          else
            await page.evaluate(
              async ({ mode, target }) => {
                if (mode === 'popup') {
                  const popup = window.open(target)
                  if (popup)
                    await new Promise<void>((resolve) => {
                      popup.onload = () => resolve()
                      setTimeout(resolve, 300)
                    })
                } else if (mode === 'socket') {
                  await new Promise<void>((resolve) => {
                    const ws = new WebSocket(target.replace('http', 'ws'))
                    ws.onclose = () => resolve()
                    ws.onerror = () => resolve()
                  })
                } else await fetch(mode === 'resource' ? target : '/' + mode).catch(() => null)
              },
              { mode, target },
            )
          return []
        },
      }
      const failure = await runRuntime({
        baseUrl,
        browser,
        config: TEST_RUNTIME_CONFIG,
        rules: [rule],
      }).then(
        () => null,
        (error) => String(error),
      )
      if (mode === 'moved') expect(failure).toContain('최종 화면 경로')
      expect(received, mode).toBe(0)
      expect(failure ?? mode, mode).toMatch(/돌리지 못했다/)
    }
  } finally {
    await browser.close()
    app.close()
    external.close()
  }
}, 60000)
