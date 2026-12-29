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
