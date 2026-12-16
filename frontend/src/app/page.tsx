'use client'

import { useEffect, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import Loader from '@/components/landing/Loader'
import Hero from '@/components/landing/Hero'
import HowItWorks from '@/components/landing/HowItWorks'

const LOADER_MS = 1800

export default function LandingPage() {
  const [loading, setLoading] = useState(true)
  const still = useReducedMotion()

  useEffect(() => {
    const timer = setTimeout(() => setLoading(false), still ? 0 : LOADER_MS)
    return () => clearTimeout(timer)
  }, [still])

  return (
    <div className="min-h-screen bg-ink">
      <Loader visible={loading} />
      <Hero />
      <HowItWorks />
    </div>
  )
}
