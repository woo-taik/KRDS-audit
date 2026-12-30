import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { it, expect } from 'vitest'
import { goldenConfig, readFilesAt, listFilesAt, prefixOf } from './git-sources.js'
import { makeTarget } from './temp-target.js'

it('작업 트리 설정이 변경돼도 기록한 설정과 한글 파일을 복원한다', () => {
  const target = makeTarget({
    'app/krds-golden.json': '{}',
    'app/krds.config.json': 'original',
    'app/한 글.tsx': '첫 줄\n끝',
    'app/empty.ts': '',
  })
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-C',
        target.root,
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=test@example.invalid',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.autocrlf=false',
        ...args,
      ],
      { encoding: 'utf8' },
    ).trim()
  try {
    git('init', '-q')
    git('add', 'app')
    git('commit', '-qm', 'snapshot')
    const source = git('rev-parse', 'HEAD')
    const root = join(target.root, 'app')
    const prefix = prefixOf(root)
    const config = join(root, 'krds.config.json')
    writeFileSync(config, 'next')
    git('commit', '-qam', 'config')
    writeFileSync(config, 'uncommitted')
    expect(goldenConfig(root, prefix, null)).toBe('original')
    expect(goldenConfig(root, prefix, git('rev-parse', 'HEAD'))).toBe('next')
    expect(listFilesAt(root, source)).toContain('app/한 글.tsx')
    expect(
      readFilesAt(root, source, ['app/한 글.tsx', 'app/empty.ts', 'app/krds.config.json']),
    ).toEqual(['첫 줄\n끝', '', 'original'])
    expect(() => readFilesAt(root, source, ['app/missing.ts'])).toThrow('골든 파일')
  } finally {
    target.remove()
  }
}, 30000)
