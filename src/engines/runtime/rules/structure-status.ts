import { pageFinding } from '../scenario.js'
import type { RuntimeRule } from '../types.js'
const id = 'krds/structure-status'
export const structureStatus: RuntimeRule = {
  id,
  scope: 'page',
  check: async ({ page, route, viewport, defer }) => {
    const rows = await page.evaluate(() => {
      const results: { selector: string; detail: string; review: boolean }[] = []
      let level = 0
      for (const e of document.querySelectorAll(
        'h1,h2,h3,h4,h5,h6,[role=heading],[aria-live],[role=status],[role=alert]',
      )) {
        if (!e.checkVisibility({ visibilityProperty: true })) continue
        const selector = window.__krds!.selector(e)
        const live = e.getAttribute('aria-live')?.toLowerCase()
        if (live != null && !['off', 'polite', 'assertive'].includes(live))
          results.push({ selector, detail: '잘못된 aria-live', review: false })
        if (live === 'off' && e.matches('[role=status],[role=alert]'))
          results.push({ selector, detail: '상태 변경 전달 확인', review: true })
        if (!e.matches('h1,h2,h3,h4,h5,h6,[role=heading]')) continue
        const value = e.getAttribute('aria-level') ?? e.tagName.slice(1)
        if (!/^[1-9]\d*$/.test(value)) {
          results.push({
            selector,
            detail: '제목 수준 확인',
            review: !e.hasAttribute('aria-level'),
          })
          continue
        }
        if (Number(value) > level + 1)
          results.push({ selector, detail: '제목 단계 건너뜀 확인', review: true })
        level = Number(value)
      }
      if (
        Array.from(document.querySelectorAll('main,[role=main]')).filter(
          (el) => el.checkVisibility() && !el.closest('[aria-hidden=true]'),
        ).length !== 1
      )
        results.push({ selector: ':root', detail: '본문 영역 구분 확인', review: true })
      return results
    })
    return rows.flatMap((r) => {
      if (!r.review) return [pageFinding(id, route, viewport, r.selector, r.detail)]
      defer(r.selector, r.detail)
      return []
    })
  },
}
