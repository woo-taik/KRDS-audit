import { AxeBuilder } from '@axe-core/playwright'
import { AXE_GROUPS, AXE_REMAINDER } from '../../catalog/rules.js'
import type { RuntimeRule } from './types.js'
import { pageFinding } from './scenario.js'

const separate = Object.values(AXE_GROUPS).flat()
export function axeRule(id: keyof typeof AXE_GROUPS | 'krds/axe-aria'): RuntimeRule {
  return {
    id,
    scope: 'page',
    check: async ({ page, route, viewport, defer }) => {
      const builder = new AxeBuilder({ page })
      const configured =
        id === 'krds/axe-aria'
          ? builder
              .withTags([...AXE_REMAINDER.tags])
              .disableRules([...separate, ...AXE_REMAINDER.excluded])
          : builder.withRules([...AXE_GROUPS[id]])
      const { violations, incomplete, passes } = await configured.analyze()
      const selector = (target: readonly unknown[]) => target.map(String).join(' >>> ')
      if (!violations.length && !incomplete.length && !passes.length)
        defer(':root', '검사 대상 없음', null, 'no-target')
      for (const item of incomplete) {
        if (!item.nodes.length) defer(':root', item.help, item.id)
        for (const node of item.nodes) defer(selector(node.target), item.help, item.id)
      }
      return violations.flatMap((v) =>
        v.nodes.map((node) => ({
          ...pageFinding(id, route, viewport, selector(node.target), v.id),
          axeId: v.id,
        })),
      )
    },
  }
}
