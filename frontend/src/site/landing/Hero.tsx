import { Button } from '@/ui/Button'

export function Hero() {
  return (
    <section id="hero" className="l-hero" aria-labelledby="hero-title">
      {/* Real text first. The 3D letters take over once they have drawn. */}
      <h1 id="hero-title" className="l-title r-big">
        <span>Proof</span> <span>of</span> <span>Rare</span>
      </h1>
      <div className="l-hero__row">
        <p>
          You filmed something nobody else did. <b>Drop the clip.</b> The machine scores how rare it is. Rare ones pay out in test SOL.
        </p>
        <div className="l-acts">
          <Button href="/score">Drop a clip</Button>
          <Button href="#chain" variant="second">
            See the chain
          </Button>
        </div>
      </div>
    </section>
  )
}
