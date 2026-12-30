import { pageFinding } from '../scenario.js'
import type { RuntimeRule } from '../types.js'
const id = 'krds/field-relations'
export const fieldRelations: RuntimeRule = {
  id,
  scope: 'page',
  check: async ({ page, route, viewport, defer }) => {
    const rows = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
          'input:not([type=hidden],[type=submit],[type=button],[type=image],[type=reset]),textarea,select',
        ),
      )
        .filter((el) => el.checkVisibility({ visibilityProperty: true }))
        .map((el) => {
          const selector = window.__krds!.selector(el)
          const refs = (name: string) => (el.getAttribute(name) ?? '').split(/\s+/).filter(Boolean)
          const labels = refs('aria-labelledby')
          const invalid = el.getAttribute('aria-invalid') === 'true'
          const errors = invalid ? refs('aria-errormessage') : []
          const missing = [...labels, ...errors].filter((k) => !document.getElementById(k))
          const visible = [
            ...Array.from(el.labels ?? []),
            ...labels.map((k) => document.getElementById(k)),
          ].some(
            (l) =>
              l?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
              l.textContent?.trim(),
          )
          return {
            selector,
            missing,
            visible,
            invalid,
            error:
              errors.length > 0 || refs('aria-describedby').some((k) => document.getElementById(k)),
          }
        }),
    )
    if (!rows.length) defer(':root', '입력 없음', null, 'no-target')
    return rows.flatMap((r) => {
      if (!r.visible)
        defer(r.selector, '보이는 레이블 별도 확인 · krds/visible-label 및 krds/input-name과 대조')
      if (r.invalid && !r.error) defer(r.selector, '오류 설명 전달 방식 확인')
      return r.missing.length
        ? [
            pageFinding(
              id,
              route,
              viewport,
              r.selector,
              '연결 대상 없음 ' + r.missing.sort().join(' '),
            ),
          ]
        : []
    })
  },
}
