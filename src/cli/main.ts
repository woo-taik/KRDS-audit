import { join } from 'node:path'
import { comparisonReport } from '../report/compare-reports.js'
import { routeReport } from './routes.js'
import { ConfigError } from '../config/parse-config.js'
import { RuntimeCheckError } from '../engines/runtime/run-runtime.js'
import type { Report } from '../report/types.js'
import { TOOL_VERSION } from '../version.js'
import { CliUsageError, USAGE, parseArgs } from './parse-args.js'
import { runCheck } from './run-check.js'
import type { CliCommand, CliIo } from './types.js'

function summaryLine({ summary, baseline }: Report): string {
  const counts = [
    `미준수 ${summary.fail}`,
    `준수 ${summary.pass}`,
    `해당 없음 ${summary['not-applicable']}`,
    `검사 안 함 ${summary['not-run']}`,
    `수동 점검 ${summary.manual}`,
  ]
  if (baseline)
    counts.push(
      `새 위반 ${baseline.added.length}`,
      `해소 ${baseline.resolved.length}`,
      `미비교 ${baseline.uncompared.length}`,
      `검토 범위 ${baseline.needsReview.length}`,
    )
  return counts.join(' · ')
}

export async function main(argv: readonly string[], cwd: string, io: CliIo): Promise<number> {
  let command: CliCommand
  try {
    command = parseArgs(argv, cwd)
  } catch (error) {
    if (!(error instanceof CliUsageError)) throw error
    io.stderr(error.message)
    io.stderr(USAGE)
    return 2
  }

  if (command.kind === 'help') {
    io.stdout(USAGE)
    return 0
  }
  if (command.kind === 'version') {
    io.stdout(TOOL_VERSION)
    return 0
  }

  if (command.kind === 'compare' || command.kind === 'routes') {
    try {
      const result =
        command.kind === 'compare'
          ? await comparisonReport(command.previous, command.current, command.gate)
          : await routeReport(command.target, command.plan, command.asOf)
      const inputs =
        command.kind === 'compare' ? [command.previous, command.current] : [command.plan]
      const files = command.formats.map((format) => ({
        format,
        path: join(command.outDir, 'krds-' + command.kind + '.' + format),
      }))
      if (files.some((f) => inputs.some((p) => p?.toLowerCase() === f.path.toLowerCase())))
        throw Error('입력 파일 덮어쓰기 금지')
      for (const file of files) {
        await io.writeFile(
          file.path,
          file.format === 'md' ? result.markdown : JSON.stringify(result.data, null, 2) + '\n',
        )
        io.stdout(file.path)
      }
      return result.blocked ? 1 : 0
    } catch (error) {
      io.stderr((error as Error).message)
      return 2
    }
  }
  try {
    const result = await runCheck(command.options, TOOL_VERSION)
    for (const output of result.outputs) {
      try {
        await io.writeFile(output.path, output.text, output.exclusive)
      } catch (error) {
        throw new ConfigError('', output.path + ' 쓰기 실패: ' + (error as Error).message)
      }
      if (output.exclusive) io.stdout('기준선 저장: ' + output.path)
    }
    io.stdout(summaryLine(result.report))
    const verification = result.report.trace.verification
    if (verification) io.stdout('검수 미완료 ' + verification.issues.length + '건')
    return result.exitCode
  } catch (error) {
    if (!(error instanceof ConfigError) && !(error instanceof RuntimeCheckError)) throw error
    io.stderr(error.message)
    return 2
  }
}
