import assert from 'node:assert/strict'
import { promisify } from 'node:util'
import { execFile, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { verifyHistory } from '../dist/standards/history.js'

import { pendingReview } from '../dist/standards/review.js'

const read = (path) => readFileSync(path, 'utf8')
const pkg = JSON.parse(read('package.json'))
const pnpm = process.env.npm_execpath
assert(pnpm, 'pnpm verify:release 로 실행한다')
const root = process.cwd()
const temp = mkdtempSync(join(tmpdir(), 'krds-release-'))
const folder = join(temp, 'package')
const archive = pkg.name + '-' + pkg.version + '.tgz'
const bundle = join(temp, 'bundle')
const installed = join(folder, 'dist')
const output = resolve('reports', 'release', pkg.version)
function command(executable, args, cwd, expected = 0) {
  const result = spawnSync(executable, args, {
    cwd,
    encoding: 'utf8',
    timeout: 120000,
    env: { ...process.env, npm_config_offline: 'true', NODE_PATH: '' },
  })
  if (result.error) throw result.error
  assert.equal(result.status, expected, [args[0], result.stderr, result.stdout].join('\n'))
  return result.stdout
}

function pack() {
  mkdirSync(bundle)
  command(process.execPath, [pnpm, 'pack', '--pack-destination', bundle], root)
  const tgz = join(bundle, archive)
  const files = command('tar', ['-tf', tgz], temp).trim().split(/\r?\n/)
  for (const file of files) {
    assert(!file.includes('..') && !file.includes('\\'), file)
    if (/^package\/dist\/.+\.js$/.test(file)) {
      const src = file.replace('package/dist/', 'src/').replace(/\.js$/, '.ts')
      assert(existsSync(src) && !src.endsWith('.test.ts') && !src.startsWith('src/test/'), file)
    } else
      assert(
        /^package\/(package\.json|README\.md|LICENSE|standards\.json|standards\/history\/\d{6}\.json|dist\/catalog\/manifest.json)$/.test(
          file,
        ),
        file,
      )
  }
  command('tar', ['-xf', tgz], temp)
  for (const file of [
    'package.json',
    'dist/catalog/manifest.json',
    'standards.json',
    ...Object.values(pkg.bin),
  ])
    assert(existsSync(join(folder, file)), file)
  assert.equal(read(join(installed, 'catalog/manifest.json')), read('dist/catalog/manifest.json'))
  assert.deepEqual(verifyHistory(folder), verifyHistory(root))
  copyFileSync('pnpm-lock.yaml', join(folder, 'pnpm-lock.yaml'))
  command(
    process.execPath,
    [pnpm, 'install', '--prod', '--offline', '--frozen-lockfile', '--ignore-scripts'],
    folder,
  )
  const bins = JSON.parse(read(join(folder, 'package.json'))).bin
  const run = (name, args, expected = 0) =>
    command(process.execPath, [bins[name], ...args], folder, expected)
  assert.equal(run('krds-audit', ['--version']).trim(), pkg.version)
  assert.equal(run('krds-standards', ['catalog']), read('dist/catalog/manifest.json'))
  const history = run('krds-standards', ['history'])
  assert.deepEqual(JSON.parse(history), verifyHistory(root))
  writeFileSync(join(bundle, 'history.json'), history)
  const asOf = JSON.parse(history).at(-1).date
  const expected = pendingReview(root, asOf)
  const review = run('krds-standards', ['review', '--as-of', asOf], expected.ready ? 0 : 1)
  assert.deepEqual(JSON.parse(review), expected)
  writeFileSync(join(bundle, 'review-at-record.json'), review)
  const metadata = join(temp, 'metadata.json')
  const attachment = join(temp, 'attachment.txt')
  const candidate = join(temp, 'candidate.json')
  writeFileSync(
    metadata,
    JSON.stringify({
      sourceId: 'sample',
      edition: 'test',
      state: 'pending',
      noticeUrl: 'https://example.invalid',
    }),
  )
  writeFileSync(attachment, 'synthetic')
  const args = ['intake', metadata, attachment, candidate]
  const receipt = JSON.parse(run('krds-standards', args))
  assert.equal(receipt.attachmentSha256, createHash('sha256').update('synthetic').digest('hex'))
  run('krds-standards', args, 2)
  const preview = JSON.parse(
    run('krds-standards', ['review', '--as-of', asOf, 'standards.json', candidate], 1),
  )
  assert.equal(preview.ready, false)
  assert.equal(preview.tasks[0].sourceId, 'sample')
  const inputs = ['previous.json', 'candidate.json'].map((name) =>
    resolve('fixtures/standards', name),
  )
  const impact = run('krds-standards', ['diff', ...inputs])
  assert.deepEqual(
    JSON.parse(impact),
    JSON.parse(command(process.execPath, [pkg.bin['krds-standards'], 'diff', ...inputs], root)),
  )
  writeFileSync(join(bundle, 'sample-diff.json'), impact)
}

async function smoke() {
  const demo = join(temp, 'demo')
  cpSync('fixtures/projects/internal', demo, {
    recursive: true,
    filter: (file) => !/(?:^|[\\/])(?:reports|krds-baseline\.json|krds-evidence\.json)$/.test(file),
  })
  const html = read(join(demo, 'index.html'))
  const server = createServer((_req, res) =>
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html),
  )
  await new Promise((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done))
  try {
    const base = 'http://127.0.0.1:' + server.address().port
    const invoke = promisify(execFile)
    const run = async (args) =>
      invoke(
        process.execPath,
        [pkg.bin['krds-audit'], 'check', demo, '--url', base, '--format', 'md,json,sarif', ...args],
        { cwd: folder, timeout: 120000, env: { ...process.env, NODE_PATH: '' } },
      )
    const baseline = join(demo, 'krds-baseline.json')
    const report = (ext) => read(join(demo, 'reports', 'krds', 'krds-report.' + ext))
    await run(['--update-baseline'])
    const first = read(baseline)
    assert.equal(JSON.parse(first).version, 2)
    await run(['--update-baseline'])
    assert.equal(read(baseline + '.candidate'), first)
    await run([])
    const files = () => ['md', 'json', 'sarif'].map(report)
    const previous = files()
    assert.equal(JSON.parse(report('json')).summary['not-run'], 0)
    assert.equal(JSON.parse(report('sarif')).version, '2.1.0')
    assert(report('md').includes('KRDS 검사 결과'))
    await run([])
    assert.deepEqual(files(), previous)
    const saved = join(temp, 'previous.json')
    writeFileSync(saved, previous[1])
    const analyze = (args) =>
      command(
        process.execPath,
        [pkg.bin['krds-audit'], ...args, '--format', 'md,json', '--out', temp],
        folder,
      )
    analyze(['routes', demo])
    assert.equal(JSON.parse(read(join(temp, 'krds-routes.json'))).ready, true)
    analyze([
      'compare',
      saved,
      join(demo, 'reports/krds/krds-report.json'),
      '--gate',
      'required-new',
    ])
    const diff = JSON.parse(read(join(temp, 'krds-compare.json')))
    assert.deepEqual([diff.added, diff.resolved, diff.uncompared], [[], [], []])
  } finally {
    server.close()
  }
}

function publishLocal() {
  for (const file of [
    'pnpm-lock.yaml',
    'standards.json',
    'dist/catalog/manifest.json',
    'docs/standards-usage.md',
    'docs/runtime-review.md',
  ])
    copyFileSync(file, join(bundle, file.split('/').at(-1)))
  const lines = readdirSync(bundle)
    .sort()
    .map(
      (name) =>
        createHash('sha256')
          .update(readFileSync(join(bundle, name)))
          .digest('hex') +
        '  ' +
        name,
    )
  writeFileSync(join(bundle, 'SHA256SUMS'), lines.join('\n') + '\n')
  mkdirSync(output, { recursive: true })
  for (const file of readdirSync(bundle)) copyFileSync(join(bundle, file), join(output, file))
  process.stdout.write('오프라인 설치·CLI·Chromium·반복 검사 통과 ' + output + '\n')
}

try {
  pack()
  await smoke()
  publishLocal()
} finally {
  rmSync(temp, { recursive: true, force: true })
}
