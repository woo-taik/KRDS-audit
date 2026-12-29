import { firstRoute, pageFinding } from '../scenario.js'
import type { RuntimeRule } from '../types.js'
import { uniqueSelector } from '../unique-selector.js'
import { press } from '../zoom.js'

export const zoomScalesText: RuntimeRule = {
  id: 'krds/zoom-scales-text',
  scope: 'scenario',
  check: async ({ open, viewport, config, defer }) => {
    const route = firstRoute(config)
    const page = await open(route)
    const sample = await page.$(config.selectors.textSample)
    if (!sample) {
      defer(':root', '확대 표본을 찾을 수 없음')
      return []
    }

    const size = () => sample.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
    const sampleBefore = await size()

    // 이미 가장 크면 줄여서 잰다 — 어느 쪽이든 배율을 바꾸는지가 문제다.
    const grew = await press(page, config.selectors.zoomIn)
    if (!grew && !(await press(page, config.selectors.zoomOut))) {
      defer(':root', '확대·축소 조작 불가')
      return []
    }
    const after = await size()
    const moved = grew ? after > sampleBefore : after < sampleBefore
    if (moved) return []
    return [
      pageFinding(
        'krds/zoom-scales-text',
        route,
        viewport,
        await uniqueSelector(sample),
        config.selectors.textSample,
      ),
    ]
  },
}
