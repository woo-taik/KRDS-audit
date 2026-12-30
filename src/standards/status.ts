import { MANIFEST } from '../catalog/manifest.js'
import { isDate } from './date.js'
import type { RecordEntry } from './records.js'

export function status(records: RecordEntry[], asOf: string) {
  if (!isDate(asOf)) throw new Error('--as-of YYYY-MM-DD가 필요하다')
  const ids = [
    ...new Set([...MANIFEST.documents.map((d) => d.sourceId), ...records.map((r) => r.sourceId)]),
  ].sort()
  const documents = ids.map((sourceId) => {
    const record = records.find((d) => d.sourceId === sourceId)
    const installedEdition =
      MANIFEST.documents.find((d) => d.sourceId === sourceId)?.edition ?? null
    const alerts: string[] = []
    if (!record) alerts.push('no-record')
    if (!record?.checkedOn || record.checkedOn > asOf) alerts.push('unverified')
    if (record?.checkDue && record.checkDue < asOf) alerts.push('overdue')
    if (record && !record.checkDue) alerts.push('no-check-deadline')
    if (record?.failure) alerts.push('check-failed')
    if (record && !record.attachmentSha256) alerts.push('missing-hash')
    if (record && record.state !== 'pending' && (!record.reviewerRole || !record.reviewReason))
      alerts.push('missing-review')
    if (record?.state === 'pending') alerts.push('pending')
    if (record?.effectiveFrom) {
      if (record.effectiveFrom > asOf) alerts.push('scheduled')
      else if (record.state === 'pending') alerts.push('effective-unreviewed')
    }
    if (record?.approvedEdition && record.approvedEdition !== installedEdition)
      alerts.push('edition-mismatch')
    return {
      sourceId,
      installedEdition,
      state: record?.state ?? null,
      reviewReason: record?.reviewReason ?? null,
      reviewerRole: record?.reviewerRole ?? null,
      observedEdition: record?.edition ?? null,
      approvedEdition: record?.approvedEdition ?? null,
      checkedOn: record?.checkedOn ?? null,
      checkDue: record?.checkDue ?? null,
      effectiveFrom: record?.effectiveFrom ?? null,
      failure: record?.failure ?? null,
      alerts,
    }
  })
  return { asOf, catalogVersion: MANIFEST.version, documents }
}
