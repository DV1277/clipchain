import { SiteFooter } from '@/site/Footer'
import { SiteHeader } from '@/site/Header'
import '@/ui/rare.css'
import '@/site/site.css'

/** The reading pages: server rendered, no 3D, no effects. */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="r-root s-page">
      <SiteHeader />
      {children}
      <SiteFooter />
    </div>
  )
}
