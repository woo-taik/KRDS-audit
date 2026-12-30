import type { Level, Rule, Verdict } from '../catalog/types.js'
import type { FingerprintedFinding, Report, ComparisonIssue } from './types.js'

const REASONS: Record<ComparisonIssue['reason'], string> = {
  'new-unit': '새 검사 범위',
  revision: '판정 개정',
  scope: '범위 변경',
  engine: '엔진 변경',
  target: '대상 변경',
  'not-run': '검사 안 함',
  'not-applicable': '해당 없음',
  retired: '폐지',
  manual: '수동 확인 필요',
}
const CONDITIONS: Record<Rule['appliesTo'], string> = {
  all: '전체',
  'non-popup': '팝업 제외',
  search: '검색',
  zoom: '확대',
  login: '로그인',
  application: '신청',
}
const LEVEL_LABEL: Record<Level, string> = {
  required: '필수',
  recommended: '권장',
  excellent: '우수',
}

/** 표와 절이 같은 순서다. 미준수만 규칙마다 자세히 쓴다. */
const VERDICT_ORDER: { verdict: Verdict; label: string }[] = [
  { verdict: 'fail', label: '미준수' },
  { verdict: 'pass', label: '준수' },
  { verdict: 'not-applicable', label: '해당 없음' },
  { verdict: 'not-run', label: '검사 안 함' },
  { verdict: 'manual', label: '수동 점검' },
]

/** 백틱을 품은 값도 코드로 감싼다. */
const code = (text: string) => (text.includes('`') ? `\`\` ${text} \`\`` : `\`${text}\``)

function findingLine(finding: FingerprintedFinding): string {
  const axe = finding.kind === 'page' && finding.axeId ? ' · axe ' + code(finding.axeId) : ''
  const mark = finding.isNew ? '**새** ' : ''
  const where =
    finding.kind === 'source'
      ? code(`${finding.file}:${finding.line}:${finding.column}`)
      : `${code(finding.route)} @${finding.viewport}px ${code(finding.selector)}`

  return `- ${mark}${where} — ${code(finding.snippet)}${axe}`
}

/** 사람이 읽는 보고서. 모양은 `render-markdown.test.ts`의 기대 문자열이 정본이다. */
export function renderMarkdown(rules: readonly Rule[], report: Report): string {
  const ruleOf = new Map(rules.map((rule) => [rule.id, rule]))
  const titleOf = (id: string) => ruleOf.get(id)?.title ?? id

  const lines = [
    `# KRDS 검사 결과 — ${report.target}`,
    '',
    `${report.tool.name} ${report.tool.version} · 규칙 ${report.rules.length}개`,
    '',
    '| 판정 | 규칙 수 |',
    '| --- | ---: |',
    ...VERDICT_ORDER.map(({ verdict, label }) => `| ${label} | ${report.summary[verdict]} |`),
    '',
  ]

  if (report.baseline) {
    const { added, resolved } = report.baseline
    const cleanup = resolved.length > 0 ? ` — 해소 확인: ${resolved.map(code).join(', ')}` : ''
    lines.push(`기준선: 새 위반 ${added.length}건 · 해소 ${resolved.length}건${cleanup}`, '')
  }

  for (const { verdict, label } of VERDICT_ORDER) {
    const group = report.rules.filter((rule) => rule.verdict === verdict)
    if (group.length === 0) continue

    lines.push(`## ${label}`, '')

    if (verdict !== 'fail') {
      lines.push(...group.map((rule) => `- ${rule.ruleId} — ${titleOf(rule.ruleId)}`), '')
      continue
    }

    for (const result of group) {
      const rule = ruleOf.get(result.ruleId)
      const basis = (rule?.basis ?? []).map((b) => `[${b.doc} ${b.ref}](${b.url})`).join(' · ')

      lines.push(
        `### ${result.ruleId} — ${titleOf(result.ruleId)}`,
        '',
        `${rule ? LEVEL_LABEL[rule.level] : ''} · 근거: ${basis}`,
        '',
        `고칠 방법: ${rule?.fix ?? ''}`,
        '',
        ...result.findings.map(findingLine),
        '',
      )
    }
  }

  const cell = (v: string) => v.replaceAll('|', '\\|').replace(/[\r\n]+/g, ' ')
  const { catalog, rules: rows } = report.trace
  lines.push(
    '## 검사 기준과 확인 범위',
    '',
    '카탈로그 ' + catalog.version + ' · ' + code(catalog.hash),
    '',
    '준수는 실행한 자동 검사에서 위반이 발견되지 않았다는 뜻이다. 조항 전체의 충족 여부는 별도 확인한다.',
    '',
  )
  for (const d of catalog.documents)
    lines.push('- [' + d.doc + ' ' + d.edition + '](' + d.noticeUrl + ') — ' + d.note)
  lines.push(
    '',
    '| 규칙 | 판정 개정 | 참조 조항 | 적용 및 실행 범위 | 추가 확인 |',
    '| --- | --- | --- | --- | --- |',
  )
  for (const r of rows) {
    const refs = r.basis.map((b) => `[${b.doc} ${b.edition} ${b.clause}](${b.url})`).join(' · ')
    const scope = `${CONDITIONS[r.appliesTo]} · ${cell(r.reason)} · 완료 ${r.completed}/시도 ${r.attempted}`
    const review = [r.review, r.evidence].filter(Boolean).join(' · ')
    lines.push(`| ${r.ruleId} | ${r.revision} | ${refs} | ${scope} | ${review} |`)
  }
  lines.push('')
  const { policy, verification } = report.trace
  if (policy)
    lines.push(
      '사업 기준일 ' +
        policy.asOf +
        ' · ' +
        policy.agency +
        ' · ' +
        policy.audience +
        ' · ' +
        policy.style +
        ' · ' +
        policy.gate,
      '',
    )
  lines.push(
    '## 조항별 검수표',
    '',
    '| 근거 | 규칙 | 단계 · 담당 | 적용 조건 · 상태 | 자동 대응 | 잔여 검토 |',
    '| --- | --- | --- | --- | --- | --- |',
  )
  for (const row of rows.filter((r) => r.engine === 'manual')) {
    const clauses = row.basis.map((b) => b.doc + ' ' + b.clause).join(' · ')
    const linked = row.linkedRuleIds.length
      ? '부분 대응 · ' + row.linkedRuleIds.join(', ')
      : '자동 미구현'
    const condition = row.appliesTo === 'all' ? '전체' : '조건부 · ' + CONDITIONS[row.appliesTo]
    lines.push(
      `| ${clauses} | ${row.ruleId} | ${row.phase} · ${row.owner} | ${condition} · ${cell(row.applicability.reason)} | ${linked} | ${cell(row.review)} |`,
    )
  }
  lines.push('')
  const fields = report.rules.filter((r) =>
    ['krds/visible-label', 'krds/field-relations', 'krds/input-name'].includes(r.ruleId),
  )
  if (fields.length === 3 && fields.some((f) => f.verdict === 'fail' || f.verdict === 'manual')) {
    lines.push(
      '## 입력 레이블 교차 확인',
      '',
      '정적 코드, 렌더링된 연결 대상, 접근 가능한 이름을 함께 확인한다. 소스와 화면 요소의 일치 여부는 별도 확인한다.',
      '',
    )
    for (const field of fields)
      lines.push('- ' + field.ruleId + ' · ' + field.verdict + ' · ' + field.findings.length + '건')
    lines.push('')
  }
  const notes = rows.flatMap((r) => r.notes)
  if (notes.length) {
    lines.push('## 측정 보류와 대상 없음', '')
    for (const n of notes)
      lines.push(
        `- ${n.ruleId} · ${code(n.unit)} · ${code(n.selector)} · ${n.axeId ?? ''} ${cell(n.detail)}`,
      )
    lines.push('')
  }
  if (verification) {
    lines.push('## 재검수 목록', '', '미완료 ' + verification.issues.length + '건', '')
    for (const issue of verification.issues)
      lines.push('- ' + issue.ruleId + ' · ' + cell(issue.reason))
    lines.push(
      '',
      '## 증빙 대장',
      '',
      '| 규칙 | 검토 키 | 요구사항 · 과업 | 증빙 · 담당 | 검토일 · 재검토일 | 결과 · 사유 |',
      '| --- | --- | --- | --- | --- | --- |',
    )
    for (const { ruleId, reviewKey, record: r } of verification.rows) {
      const values = r
        ? [
            r.requirementId + ' · ' + r.taskId,
            r.evidenceRef + ' · ' + r.reviewer,
            r.reviewedOn + ' · ' + r.reviewBy,
            r.result + ' · ' + r.reason,
          ]
        : ['', '', '', '누락']
      lines.push(`| ${ruleId} | ${code(reviewKey)} | ${values.map(cell).join(' | ')} |`)
    }
    lines.push('')
  }
  if (report.baseline) {
    const b = report.baseline
    lines.push('## 기준선 v' + b.version + ' 비교 범위', '')
    if (b.previousCatalog)
      lines.push(`이전 카탈로그 ${b.previousCatalog.version} · ${code(b.previousCatalog.hash)}`, '')
    if (b.version === 1)
      lines.push(
        '기존 식별자만 비교했다. 이전 검사 범위를 알 수 없어 사라진 위반은 미비교로 남긴다.',
        '',
      )
    lines.push(
      '미비교 ' + b.uncompared.length + '건 · 검토 필요 ' + b.needsReview.length + '개 범위',
      '',
    )
    for (const item of b.skipped)
      lines.push(`- 이전 범위 미비교 · ${item.ruleId} ${code(item.unit)} · ${REASONS[item.reason]}`)
    for (const item of b.needsReview)
      lines.push(
        `- 재검토 · ${item.ruleId} ${code(item.unit)} · ${REASONS[item.reason]} · 위반 ${item.fingerprints.length}건`,
      )
    if (b.uncompared.length) lines.push('- 미비교 식별자 ' + b.uncompared.map(code).join(', '))
    lines.push('')
  }
  return lines.join('\n')
}
