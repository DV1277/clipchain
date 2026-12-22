// Real clips and real results, shown as examples. Every image is public domain
// or CC0, and every number is what Clipchain actually scored or paid.
// The 60 clips in eval/ may be shown like this, but never put in the public feed.

export interface Block {
  title: string
  image: string
  score: number
  /** What it paid on devnet, or what its score is worth. */
  amount: string
  paid: boolean
  sha256: string
  credit: string
  tx?: string
}

export const BLOCKS: Block[] = [
  {
    title: 'Total eclipse',
    image: '/examples/eclipse.jpg',
    score: 8.1,
    amount: '0.06561',
    paid: true,
    sha256: '574bbf7b7265ea2e9351de10ec71004818554c2e7cbcac6c0d6485b229dbcc14',
    credit: 'NASA, public domain',
    tx: 'https://explorer.solana.com/tx/4G2HzkvhJGU1aBR5smFRnUh28edUxaz7G55YJREK1ZpJBmcfXubU7WZDkZwze2QoidjsAqkScLQ4jVnr6KmxQfU9?cluster=devnet',
  },
  {
    title: 'Rocket launch',
    image: '/examples/rocket-launch.jpg',
    score: 6.9,
    amount: '0.04761',
    paid: true,
    sha256: '81d55a74bfb784cae9b9e862728fc9b5f881a4ced879925f92a72e2e61b30d1c',
    credit: 'NASA, public domain',
  },
  {
    title: 'Rocket landing',
    image: '/examples/rocket-landing.jpg',
    score: 8.0,
    amount: '0.064',
    paid: false,
    sha256: '4c0aaaf65b7c723273d302011dc2f5fe02925859e6dd0b85d5f76623fe024bd7',
    credit: 'U.S. Space Force, public domain',
  },
  {
    title: 'Bridge collapse',
    image: '/examples/bridge-collapse.jpg',
    score: 9.4,
    amount: '0.08836',
    paid: false,
    sha256: 'ae8fdd3b22f4b0037b22ed8e00332446f3545eaac863631dd97343a0416cadce',
    credit: 'Barney Elliott, 1940, public domain',
  },
  {
    title: 'Volcano erupts',
    image: '/examples/volcano.jpg',
    score: 8.0,
    amount: '0.064',
    paid: false,
    sha256: '02f37df2bf1b6bd8b5f5033de75f2e0ab7e35ac5b8bfe114d8d39d98ed278e72',
    credit: 'Red Sismológica Nacional (UCR-ICE), public domain',
  },
  {
    title: 'Moonwalk',
    image: '/examples/moonwalk.jpg',
    score: 9.9,
    amount: '0.09801',
    paid: false,
    sha256: '114aa6e03784b23ec7a99edf1c04eaa135d3f675ed8028a2216056286482219f',
    credit: 'NASA, public domain',
  },
]

export interface ExampleClip {
  name: string
  image: string
  alt: string
  score: number
  tier: string
  /** The bounty line shown when the goo spits it out. */
  result: string
  credit: string
}

/** The three clips the goo box offers before anyone uploads anything. */
export const FEED_CLIPS: ExampleClip[] = [
  {
    name: 'rocket_landing.mp4',
    image: '/examples/rocket-landing-wide.jpg',
    alt: 'A rocket lands upright on its pad',
    score: 8.0,
    tier: 'Rare',
    result: '+0.064 test SOL',
    credit: 'U.S. Space Force, public domain',
  },
  {
    name: 'bridge_collapse.mp4',
    image: '/examples/bridge-collapse-wide.jpg',
    alt: 'A suspension bridge deck falls apart',
    score: 9.4,
    tier: 'Extreme',
    result: '+0.08836 test SOL',
    credit: 'Barney Elliott, 1940, public domain',
  },
  {
    name: 'random_stream.mp4',
    image: '/examples/stream-wide.jpg',
    alt: 'Water running over pebbles',
    score: 1.4,
    tier: 'Common',
    result: 'No bounty. Starts at 6.0.',
    credit: 'jLasWilson, CC0',
  },
]
