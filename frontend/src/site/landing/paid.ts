// How a block's money line reads. Shared by the server's list and the live HUD.
import type { Block } from '@/stage/examples'

export const paidLine = (b: Block) => (b.paid ? `Paid ${b.amount} test SOL` : `Worth ${b.amount} test SOL`)
export const kind = (b: Block) => (b.paid ? 'paid on devnet' : 'test clip, not paid')
