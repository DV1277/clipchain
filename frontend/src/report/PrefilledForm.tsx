'use client'
import { useSearchParams } from 'next/navigation'
import { ReportForm } from './ReportForm'

/** /report?watch=<id> or ?clip=<id> arrives with the clip already filled in. */
export function PrefilledForm() {
  const params = useSearchParams()
  const clip = (params.get('watch') ?? params.get('clip') ?? '').slice(0, 500)
  return <ReportForm key={clip} prefill={clip} />
}
