import { Button } from '@/ui/Button'

export function End() {
  return (
    <section id="end" className="l-end" aria-labelledby="end-title">
      <h2 id="end-title" className="r-big">
        <span>Nobody</span> <span>will</span> <span>believe you</span>
      </h2>
      <Button href="/score" className="l-end__go">
        Prove it
      </Button>
    </section>
  )
}
