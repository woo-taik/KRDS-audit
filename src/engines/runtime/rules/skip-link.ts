import { pageFinding } from '../scenario.js'
import type { RuntimeRule } from '../types.js'

export const skipLink: RuntimeRule = {
  id: 'krds/skip-link',
  scope: 'page',
  check: async ({ page, route, viewport, defer }) => {
    await page.keyboard.press('Tab')
    const first = await page.evaluate(() => {
      const link = document.activeElement
      if (!(link instanceof HTMLAnchorElement)) return null
      const href = link.getAttribute('href') ?? ''
      if (!href.startsWith('#') || href.length < 2) return null
      let id: string
      try {
        id = decodeURIComponent(href.slice(1))
      } catch {
        return null
      }
      return {
        id,
        href,
        selector: window.__krds?.selector(link) ?? '',
        found: !!document.getElementById(id) || document.getElementsByName(id).length > 0,
      }
    })
    if (!first) {
      defer(':root', '반복 영역과 다른 건너뛰기 수단 확인')
      return []
    }
    if (!first.found)
      return [pageFinding('krds/skip-link', route, viewport, first.selector, first.href)]
    await page.keyboard.press('Enter')
    const entered = () =>
      page.evaluate((id) => {
        const target = document.getElementById(id)
        const main =
          target?.closest('main,[role="main"]') ?? target?.querySelector('main,[role="main"]')
        return !!main && main.contains(document.activeElement)
      }, first.id)
    if (!(await entered())) {
      await page.keyboard.press('Tab')
      if (!(await entered())) defer(first.selector, '실행 후 본문 초점 진입을 확인할 수 없음')
    }
    return []
  },
}
