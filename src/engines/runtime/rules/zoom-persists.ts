import { readyFor, settle } from '../run-runtime.js'
import { firstRoute, pageFinding } from '../scenario.js'
import type { RuntimeRule } from '../types.js'
import { press, rootFontSize } from '../zoom.js'

export const zoomPersists: RuntimeRule = {
  id: 'krds/zoom-persists',
  scope: 'scenario',
  check: async ({ open, viewport, config, defer }) => {
    const route = firstRoute(config)
    const page = await open(route)
    const before = await rootFontSize(page)

    if (!(await press(page, config.selectors.zoomIn))) {
      defer(':root', '확대 조작 불가')
      return []
    }
    const chosen = await rootFontSize(page)
    // 눌러도 배율이 그대로면 유지할 것이 없다 — 그건 zoom-scales-text가 잡는다.
    if (chosen === before) {
      defer(':root', '배율 변화가 없어 유지 여부를 확인할 수 없음')
      return []
    }

    const findings = []

    await page.reload({ waitUntil: 'load' })
    await settle(page, readyFor(config, route), config.timeout)
    if ((await rootFontSize(page)) !== chosen) {
      findings.push(pageFinding('krds/zoom-persists', route, viewport, ':root', 'reload'))
    }

    for (const popup of config.routes.filter((r) => r.popup)) {
      if ((await rootFontSize(await open(popup.path))) !== chosen) {
        findings.push(pageFinding('krds/zoom-persists', popup.path, viewport, ':root', 'popup'))
      }
    }

    return findings
  },
}
