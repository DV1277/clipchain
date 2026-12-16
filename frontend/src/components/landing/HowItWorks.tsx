import Link from 'next/link'
import { ExternalLink, buttonStyle } from '@/components/ui'

export const REPO_URL = 'https://github.com/DV1277/clipchain'

const STEPS = [
  { title: 'Upload', text: 'Choose a short clip you filmed yourself: weather, wildlife, sport, the sky, anything unusual.' },
  {
    title: 'Two models watch it',
    text: 'Google Gemini and TwelveLabs each name the event and judge how often something like it gets filmed. Neither sees the other’s answer.',
  },
  { title: 'See the reasons', text: 'You get a score from 0 to 10 and a receipt with what each model saw and the maths in order.' },
  { title: 'Claim', text: 'If the score is high enough, sign with your wallet and the bounty is sent in devnet SOL.' },
]

const FACTS = [
  { title: 'Devnet SOL is test money', text: 'It has no cash value and cannot be sold. Clipchain does not run on the Solana main network.' },
  { title: 'Your video stays private', text: 'It is sent to the two AI services for scoring, never shown on this site, and deleted after a set time that you see before uploading.' },
  { title: 'The score is an opinion', text: 'AI models make mistakes. When the two disagree too much, the clip is held for a person to check instead of being scored by guesswork.' },
  { title: 'You can try it without a wallet', text: 'Demo mode scores a clip the same way and pays nothing.' },
]

export default function HowItWorks() {
  return (
    <>
      <section id="how-it-works" className="mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-24">
        <h2 className="font-display text-2xl font-bold uppercase text-white sm:text-3xl">How it works</h2>
        <ol className="mt-10 grid gap-x-8 gap-y-9 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s.title} className="border-t border-cyan/30 pt-5">
              <h3 className="text-lg font-semibold text-white">
                <span className="mr-2 font-display text-cyan">{i + 1}</span>
                {s.title}
              </h3>
              <p className="mt-2 leading-relaxed text-soft">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="good-to-know" className="border-y border-cyan/10 bg-panel">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-16 sm:px-8 sm:py-20 lg:grid-cols-[1fr_2fr]">
          <h2 className="font-display text-2xl font-bold uppercase text-white sm:text-3xl">Good to know</h2>
          <dl className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
            {FACTS.map((f) => (
              <div key={f.title}>
                <dt className="text-lg font-semibold text-white">{f.title}</dt>
                <dd className="mt-1.5 leading-relaxed text-soft">{f.text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <footer className="mx-auto flex max-w-7xl flex-col gap-6 px-5 py-10 text-soft sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <p>
          Clipchain is open source. <ExternalLink href={REPO_URL}>Read the code on GitHub</ExternalLink>
        </p>
        <Link href="/app" className={buttonStyle.primary}>
          Score a clip
        </Link>
      </footer>
    </>
  )
}
