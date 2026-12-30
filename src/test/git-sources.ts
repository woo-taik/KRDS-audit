import { execFileSync } from 'node:child_process'

const git = (repo: string, args: string[]) =>
  execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })

/** 그 커밋에 있는 파일 경로(레포 기준, `/` 구분). 작업 트리가 아니라 커밋을 읽어 골든이 흔들리지 않는다. */
export function listFilesAt(repo: string, commit: string): string[] {
  // 하위 폴더에서 부르면 ls-tree는 그 폴더 기준 경로를 내므로 루트 기준으로 고정한다.
  return git(repo, ['ls-tree', '-r', '--full-tree', '--name-only', '-z', commit])
    .split('\0')
    .filter(Boolean)
}

export function readFileAt(repo: string, commit: string, file: string): string {
  return git(repo, ['show', `${commit}:${file}`])
}

/** `git -C repo`가 가리키는 레포 루트에서 본 대상 폴더의 접두어(`frontend/`). 루트면 빈 문자열. */
export function prefixOf(repo: string): string {
  return git(repo, ['rev-parse', '--show-prefix']).trim()
}

export function goldenConfig(repo: string, prefix: string, configCommit: string | null) {
  const commit =
    configCommit ?? git(repo, ['log', '-1', '--format=%H', '--', 'krds-golden.json']).trim()
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit))
    throw new Error('골든 설정 커밋을 확인할 수 없다. configCommit에 전체 커밋 ID를 지정한다.')
  return readFileAt(repo, commit, prefix + 'krds.config.json')
}

// 파일별 Git 프로세스 생성 비용을 줄이고 원본 바이트 길이로 한글 경계를 보존한다.
export function readFilesAt(repo: string, commit: string, paths: string[]) {
  if (!paths.length) return []
  if (paths.some((p) => /[\r\n]/.test(p))) throw new Error('골든 경로에 줄바꿈이 있다')
  const data = execFileSync('git', ['-C', repo, 'cat-file', '--batch'], {
    input: paths.map((p) => commit + ':' + p + '\n').join(''),
    maxBuffer: 256 * 1024 * 1024,
  })
  let start = 0
  return paths.map((path) => {
    const end = data.indexOf(10, start)
    const match = /^[a-f0-9]+ blob (\d+)$/.exec(data.toString('ascii', start, end))
    if (!match) throw new Error('골든 파일을 읽지 못했다 ' + path)
    start = end + 1 + Number(match[1])
    if (data[start] !== 10) throw new Error('골든 파일 길이 오류 ' + path)
    const content = data.toString('utf8', end + 1, start)
    start++
    return content
  })
}
