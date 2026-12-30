import { pageFinding } from '../scenario.js'
import type { RuntimeRule } from '../types.js'
const id = 'krds/contrast-controls'
export const contrastControls: RuntimeRule = {
  id,
  scope: 'page',
  check: async ({ page, route, viewport, defer }) => {
    const controls = await page.evaluateHandle(() =>
      Array.from(
        document.querySelectorAll('button,a[href],input,select,textarea,[role=button]'),
      ).filter((e) => window.__krds!.visible(e) && e.checkVisibility({ opacityProperty: true })),
    )
    await page.emulateMedia({ forcedColors: 'active' })
    const states = await controls.evaluate((nodes) =>
      nodes.map((e) => ({
        attached: e.isConnected,
        selector: window.__krds!.selector(e),
        visible: window.__krds!.visible(e) && e.checkVisibility({ opacityProperty: true }),
      })),
    )
    if (!states.length) defer(':root', '조작 요소 없음', null, 'no-target')
    const findings = []
    for (const state of states) {
      if (!state.attached) defer(':root', '강제 색상에서 교체된 요소 확인')
      else if (!state.visible)
        findings.push(pageFinding(id, route, viewport, state.selector, '강제 색상에서 숨김'))
    }
    return findings
  },
}
