import { join } from 'node:path'
import { it, expect } from 'vitest'
import { runCheck } from '../cli/run-check.js'
import { serveFixture } from '../test/serve-fixture.js'
import { RENDER_REPORT, RENDER_RULES } from '../test/render-report.js'
import { renderJson } from './render-json.js'
import { renderMarkdown } from './render-markdown.js'
import { renderSarif } from './render-sarif.js'

it('고정한 위반·기준선 보고서의 직렬화 계약을 유지한다', async () => {
  const report = { ...RENDER_REPORT, target: 'sample-project' }
  await expect(renderJson(report)).toMatchFileSnapshot('./snapshots/report.json.snap')
  await expect(renderMarkdown(RENDER_RULES, report)).toMatchFileSnapshot(
    './snapshots/report.md.snap',
  )
  await expect(renderSarif(RENDER_RULES, report)).toMatchFileSnapshot(
    './snapshots/report.sarif.snap',
  )
})

it.each(['public', 'internal'])(
  '%s에서 실제 화면·소스·CSS 보고서와 v2 기준선을 두 번 생성해 바이트로 비교한다',
  async (name) => {
    const target = join(process.cwd(), 'fixtures', 'projects', name)
    const server = await serveFixture(target)
    try {
      const options = {
        target,
        url: server.baseUrl,
        updateBaseline: true,
        outDir: join(target, 'reports'),
      }
      const a = await runCheck({ ...options, formats: ['md', 'json', 'sarif'] }, 'test')
      const b = await runCheck({ ...options, formats: ['sarif', 'json', 'md'] }, 'test')
      expect(a.exitCode).toBe(0)
      expect(a.report.summary['not-run']).toBe(0)
      expect(a.outputs).toHaveLength(4)
      expect(a.outputs.some((o) => o.exclusive && JSON.parse(o.text).version === 2)).toBe(true)
      expect(a.outputs.map((o) => o.path)).toEqual(b.outputs.map((o) => o.path))
      for (const [i, file] of a.outputs.entries())
        expect(Buffer.from(file.text).equals(Buffer.from(b.outputs[i]!.text)), file.path).toBe(true)
    } finally {
      await server.close()
    }
  },
  120000,
)
