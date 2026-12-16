import type { Metadata } from 'next'
import ReceiptView from '@/components/receipt/ReceiptView'

export const metadata: Metadata = {
  title: 'Clip receipt | Clipchain',
  description: 'Why this clip got its rarity score, what each AI model saw, and what it paid.',
  // Receipts are for people who were given the link.
  robots: { index: false },
}

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <ReceiptView id={id} />
}
