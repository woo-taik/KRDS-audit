import { createHash } from 'node:crypto'
import { createReadStream, lstatSync, writeFileSync } from 'node:fs'
import { parseRecords, type RecordEntry } from './records.js'

export async function intake(
  ledger: RecordEntry[],
  metadata: RecordEntry[],
  attachment: string,
  output: string,
) {
  const [row] = metadata
  if (!row || metadata.length !== 1 || row.state !== 'pending')
    throw new Error('반입할 pending 문서 한 건이 필요하다')
  if (!lstatSync(attachment).isFile()) throw new Error('원문은 일반 파일이어야 한다')
  const hash = createHash('sha256')
  let bytes = 0
  for await (const chunk of createReadStream(attachment)) {
    hash.update(chunk)
    bytes += chunk.length
  }
  if (!bytes) throw new Error('빈 원문')
  const attachmentSha256 = hash.digest('hex')
  if (row.attachmentSha256 && row.attachmentSha256 !== attachmentSha256)
    throw new Error('원문 SHA-256 불일치')
  const old = ledger.find((d) => d.sourceId === row.sourceId)
  const candidate = {
    ...row,
    attachmentSha256,
    approvedEdition: old?.approvedEdition ?? null,
    reviewerRole: null,
    reviewReason: null,
    checkedOn: null,
    checkDue: null,
    failure: null,
  }
  const records = parseRecords(
    JSON.stringify([...ledger.filter((d) => d.sourceId !== row.sourceId), candidate]),
  )
  writeFileSync(output, JSON.stringify(records, null, 2) + '\n', { flag: 'wx' })
  return {
    sourceId: row.sourceId,
    edition: row.edition,
    attachmentSha256,
    bytes,
    compared: row.attachmentSha256 !== null,
  }
}
