'use client'
// Who may see this page. Everyone else is told nothing about it, and their
// browser does not even fetch the screen's code.
import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useMe } from '@/session/me'

const AdminApp = dynamic(() => import('./AdminApp'), { ssr: false })

function Door() {
  const me = useMe()
  const admin = me.data?.user.role === 'admin' && !me.data.user.isTemporary
  useEffect(() => {
    if (admin) document.title = 'Admin | Clipchain'
  }, [admin])

  if (me.isPending) return <main className="gate" aria-busy="true" />
  if (admin) return <AdminApp />
  if (me.isError) {
    return (
      <main className="gate">
        <p>This page didn’t load.</p>
        <button type="button" className="adm-btn" onClick={() => void me.refetch()}>
          Try again
        </button>
      </main>
    )
  }
  return (
    <main className="gate">
      <h1>Not here</h1>
    </main>
  )
}

export function Gate() {
  const [client] = useState(() => new QueryClient())
  return (
    <QueryClientProvider client={client}>
      <Door />
    </QueryClientProvider>
  )
}
