import { pageFinding } from '../scenario.js'
import type { RuntimeRule } from '../types.js'
const id = 'krds/text-reflow'
export const textReflow: RuntimeRule = {
  id,
  scope: 'page',
  check: async ({ page, route, viewport, defer }) => {
    const measure = () =>
      page.evaluate(() => {
        const root = document.documentElement
        const clipped = Array.from(document.querySelectorAll<HTMLElement>('body *'))
          .filter(
            (e) =>
              e.checkVisibility() &&
              Array.from(e.childNodes).some((n) => n.nodeType === 3 && n.textContent?.trim()),
          )
          .filter((e) => {
            const s = getComputedStyle(e)
            return (
              (['hidden', 'clip'].includes(s.overflowX) && e.scrollWidth > e.clientWidth) ||
              (['hidden', 'clip'].includes(s.overflowY) && e.scrollHeight > e.clientHeight)
            )
          })
          .map((e) => window.__krds!.selector(e))
        const covered = Array.from(
          document.querySelectorAll('button,a[href],input,select,textarea'),
        )
          .filter((e) => {
            const box = e.getBoundingClientRect()
            const x = box.left + box.width / 2
            const y = box.top + box.height / 2
            if (!window.__krds!.visible(e) || x < 0 || x >= innerWidth || y < 0 || y >= innerHeight)
              return false
            const hit = document.elementFromPoint(x, y)
            return !!hit && !e.contains(hit) && !hit.contains(e)
          })
          .map((e) => window.__krds!.selector(e))
        return {
          covered,
          clipped,
          overflow: root.scrollWidth > root.clientWidth,
          size: parseFloat(getComputedStyle(root).fontSize),
        }
      })
    const before = await measure()
    await page.evaluate(async (size) => {
      document.documentElement.style.setProperty('font-size', size * 2 + 'px', 'important')
      await document.fonts.ready
    }, before.size)
    const after = await measure()
    if (after.size !== before.size * 2) defer(':root', '루트 글자 크기 변경 확인 필요')
    for (const selector of after.covered) defer(selector, '확대 후 조작 요소 중앙 가림 확인')
    if (before.overflow || after.overflow)
      defer(':root', '문서 가로 스크롤과 콘텐츠 겹침 예외 확인')
    return after.clipped
      .filter((s) => !before.clipped.includes(s))
      .map((s) => pageFinding(id, route, viewport, s, '글자 확대 후 텍스트 영역 초과'))
  },
}
