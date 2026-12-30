import type { BrowserContext } from 'playwright'

function navigationHint(base: string, initial: string, destination: string) {
  const root = new URL(base.replace(/\/+$/, '') + '/')
  const target = new URL(destination)
  // 앱 진입점만 안내하고 로그인 쿼리나 세션 값은 출력하지 않는다.
  if (
    initial === root.href &&
    target.origin === root.origin &&
    !target.search &&
    !target.hash &&
    /^\/(?:[A-Za-z0-9_-]+\/)+$/.test(target.pathname)
  ) {
    return `앱 시작 경로가 ${target.pathname}로 이동함 — 하위 경로에 배포된 앱이면 --url ${target.origin}${target.pathname.slice(0, -1)} 사용`
  }
  return '리다이렉트가 없는 최종 화면 경로 필요'
}

// 리다이렉트는 다음 요청 전에 목적지를 검사한다.
export async function restrictOrigin(context: BrowserContext, base: string) {
  const origin = new URL(base).origin
  const socketOrigin = origin.replace(/^http/, 'ws')
  const blocked = new Set<string>()
  await context.routeWebSocket('**/*', (socket) => {
    if (new URL(socket.url()).origin === socketOrigin) {
      socket.connectToServer()
      return
    }
    blocked.add('WebSocket')
    return socket.close()
  })
  await context.route('**/*', async (route) => {
    const url = route.request().url()
    if (new URL(url).origin !== origin) {
      blocked.add('외부 요청')
      await route.abort('blockedbyclient')
      return
    }
    try {
      let address = url
      const method = route.request().method()
      const visited = new Set<string>()
      // Chromium은 같은 리다이렉트 체인의 다음 요청에 라우트 핸들러를 다시 호출하지 않는다.
      while (true) {
        if (visited.has(address) || visited.size >= 20) throw new Error('리다이렉트 반복')
        visited.add(address)
        const response = await route.fetch({ url: address, method, maxRedirects: 0 })
        const location = response.headers().location
        if (![301, 302, 303, 307, 308].includes(response.status()) || !location) {
          if (address !== url && route.request().isNavigationRequest()) {
            blocked.add(navigationHint(base, url, address))
            await route.abort('blockedbyclient')
            return
          }
          await route.fulfill({ response })
          return
        }
        address = new URL(location, address).href
        if (new URL(address).origin !== origin) {
          blocked.add('외부 리다이렉트')
          await route.abort('blockedbyclient')
          return
        }
        if (method !== 'GET' && method !== 'HEAD' && [301, 302, 303].includes(response.status()))
          throw new Error('요청 방식 변경')
      }
    } catch {
      blocked.add('요청 처리 실패')
      await route.abort('failed').catch(() => null)
    }
  })
  return () =>
    blocked.size ? new Error('화면 검사 미완료 — ' + [...blocked].sort().join(', ')) : null
}
