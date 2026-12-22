'use client'
import { useEffect, useState } from 'react'

/** A QR code as SVG. The encoder loads only when one is shown. */
export function Qr({ value, label }: { value: string; label: string }) {
  const [code, setCode] = useState<{ size: number; path: string } | null>(null)
  useEffect(() => {
    let gone = false
    void import('uqr').then(({ encode }) => {
      if (gone) return
      const { data, size } = encode(value, { ecc: 'M', border: 3 })
      let path = ''
      data.forEach((row, y) => row.forEach((dark, x) => dark && (path += `M${x} ${y}h1v1h-1z`)))
      setCode({ size, path })
    })
    return () => {
      gone = true
    }
  }, [value])
  if (!code) return <div className="r-skeleton qr" />
  return (
    <svg className="qr" viewBox={`0 0 ${code.size} ${code.size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={code.size} height={code.size} fill="#e9fff4" />
      <path d={code.path} fill="#030305" />
    </svg>
  )
}
