import { ZOOM_STEPS } from '../../../catalog/rules.js'
import { firstRoute, pageFinding } from '../scenario.js'
import type { RuntimeRule } from '../types.js'
import { zoomSteps } from '../zoom.js'

export const zoomFiveSteps: RuntimeRule = {
  id: 'krds/zoom-five-steps',
  scope: 'scenario',
  check: async ({ open, viewport, config, defer }) => {
    const route = firstRoute(config)
    const steps = await zoomSteps(await open(route), config)

    if (steps.length <= 1) {
      defer(':root', '확대 단계 측정 불가')
      return []
    }
    return steps.length === ZOOM_STEPS
      ? []
      : [pageFinding('krds/zoom-five-steps', route, viewport, ':root', `${steps.length}단계`)]
  },
}
