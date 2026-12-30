import { errors } from 'playwright'
import { pageFinding } from '../scenario.js'
import type { RuntimeRule } from '../types.js'

export const searchOnEveryScreen: RuntimeRule = {
  id: 'krds/search-on-every-screen',
  scope: 'page',
  check: async ({ page, route, viewport, config, defer }) => {
    const { search, searchReady } = config.selectors
    const candidates = Array.isArray(search) ? search : [search]
    for (const selector of candidates) {
      for (const entry of await page.locator(selector).all()) {
        if (!(await entry.isVisible()) || !(await entry.isEnabled())) continue
        if (!searchReady) return []
        const destination = page.locator(searchReady).filter({ visible: true }).first()
        if (await destination.isVisible()) return []
        try {
          await entry.click({ timeout: config.timeout })
          await destination.waitFor({ state: 'visible', timeout: config.timeout })
        } catch (error) {
          if (!(error instanceof errors.TimeoutError)) throw error
          defer(selector, '검색 진입 후 지정한 검색 화면을 확인하지 못함')
        }
        return []
      }
    }
    return [
      pageFinding('krds/search-on-every-screen', route, viewport, ':root', candidates.join(' | ')),
    ]
  },
}
