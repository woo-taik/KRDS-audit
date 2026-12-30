import { pageFinding } from '../scenario.js'
import type { RuntimeRule } from '../types.js'
const id = 'krds/keyboard-modal'
export const keyboardModal: RuntimeRule = {
  id,
  scope: 'page',
  check: async ({ page, route, viewport, defer, config }) => {
    const trigger = config.selectors.modalTrigger
    const opener = trigger ? page.locator(trigger).filter({ visible: true }).first() : null
    const activated = opener !== null && (await opener.isVisible())
    if (activated) {
      await opener.focus({ timeout: config.timeout })
      await page.keyboard.press('Enter')
    }
    const dialog = page
      .locator('dialog:modal,[role=dialog][aria-modal=true],[role=alertdialog][aria-modal=true]')
      .filter({ visible: true })
      .last()
    if (!(await dialog.isVisible())) {
      if (activated) defer(trigger!, 'Enter로 모달 열림 확인 필요')
      const controls = await page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLElement>('[role=button],[role=link]'))
          .filter(
            (el) =>
              el.checkVisibility() &&
              el.tabIndex < 0 &&
              !el.closest('[inert],[aria-disabled=true]') &&
              !el.matches(':disabled'),
          )
          .map((el) => window.__krds!.selector(el)),
      )
      for (const selector of controls) defer(selector, 'Tab 진입 또는 대체 키보드 조작 확인')
      if (activated) return []
      const visited = new Set<string>()
      for (let i = 0; i < config.maxTabStops; i++) {
        await page.keyboard.press('Tab')
        const stop = await page.evaluate(() => {
          const el = document.activeElement
          if (!el || el === document.body) return null
          const rect = el.getBoundingClientRect()
          const shown =
            window.__krds!.visible(el) &&
            el.checkVisibility({ opacityProperty: true }) &&
            rect.right > 0 &&
            rect.bottom > 0 &&
            rect.left < innerWidth &&
            rect.top < innerHeight
          return { selector: window.__krds!.selector(el), shown }
        })
        if (!stop || visited.has(stop.selector)) break
        visited.add(stop.selector)
        if (!stop.shown) defer(stop.selector, 'Tab 초점 요소의 가시성 확인')
        if (i + 1 === config.maxTabStops) defer(':root', 'Tab 검사 한도 도달')
      }
      if (!controls.length && !visited.size)
        defer(':root', '키보드 이동 대상 없음', null, 'no-target')
      return []
    }
    const selector = await dialog.evaluate((el) => window.__krds!.selector(el))
    const focus = () =>
      dialog.evaluate((el) => {
        const active = document.activeElement
        if (!active || active === document.body) return null
        return el.contains(active) ? window.__krds!.selector(active) : ''
      })
    if (!(await focus())) defer(selector, '모달 초기 초점 확인')
    const seen = new Set<string>()
    for (let i = 0; i < config.maxTabStops; i++) {
      await page.keyboard.press('Tab')
      if (!(await dialog.isVisible())) {
        defer(selector, 'Tab 중 모달 닫힘 확인')
        return []
      }
      const active = await focus()
      if (active === '')
        return [pageFinding(id, route, viewport, selector, 'Tab으로 배경에 초점 이탈')]
      if (active === null) {
        defer(selector, '브라우저 또는 본문으로 초점 이동 확인')
        break
      }
      if (seen.has(active)) break
      seen.add(active)
      if (
        await page.evaluate(
          () =>
            !document.activeElement?.checkVisibility({
              visibilityProperty: true,
              opacityProperty: true,
            }),
        )
      )
        defer(active, '초점 요소 표시 확인')
      if (i + 1 === config.maxTabStops) defer(selector, 'Tab 검사 한도 도달')
    }
    if (activated) {
      await page.keyboard.press('Escape')
      if (
        (await dialog.isVisible()) ||
        !(await opener.isVisible()) ||
        !(await opener.evaluate((el) => el === document.activeElement))
      )
        defer(selector, '닫기 및 실행 요소로 초점 복귀 확인')
    }
    return []
  },
}
