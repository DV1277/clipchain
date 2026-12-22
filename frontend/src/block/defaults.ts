// The launch settings, used until the server answers. It enforces its own.
import type { ApiConfig } from '@shared/api.ts'

export const DEFAULT_CONFIG: ApiConfig = {
  cluster: 'devnet',
  payoutMode: 'mock',
  programId: null,
  payoutAddress: null,
  minScore: 6,
  coefficientSol: 0.001,
  maxPayoutSol: 0.1,
  maxClipSeconds: 60,
  maxClipBytes: 100 * 1024 * 1024,
  retentionDays: 30,
  categories: [],
}
