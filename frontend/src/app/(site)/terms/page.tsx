// NOT REVIEWED BY A LAWYER. Kept out of search engines until one has read it.
// Open legal items (OVERHAUL.md section 10). The public feed must not open
// until all of them are done:
//  1. TAKE IT DOWN Act: a report route that works without an account, removal
//     within 48 hours of a valid request, reasonable effort to remove copies,
//     a tracking number. (/report is built. A
//     lawyer has not read it or the steps behind it.)
//  2. Child abuse material: report known cases to NCMEC, turn on scanning for
//     the public storage address and confirm it covers this setup, write down
//     the steps.
//  3. Copyright: publish a takedown route and register a DMCA agent.
//  4. A person approves every clip before it goes public.
//  5. These pages: today's consent covers analysis only, not publishing. The
//     sharing licence below needs a lawyer's wording.
//  6. AI providers: confirm the Gemini paid tier and the TwelveLabs training
//     opt-out.
// Also open: who the other party to these terms is, governing law, liability
// wording, a private contact address, and advice for countries outside the US.
import type { Metadata } from 'next'
import Link from 'next/link'
import { Doc } from '@/site/Doc'
import { bounty, DAILY_CAP_SOL, MAX_CLIP_MB, MAX_CLIP_SECONDS, REPO_URL, RETENTION_DAYS, RULES, score, short } from '@/site/rules'
import { SHARE_HOLD_DAYS } from '@shared/watch.ts'

export const metadata: Metadata = {
  title: 'Terms | Clipchain',
  description: 'The rules for using Clipchain: what you may send, how bounties in test SOL work, and what is not promised.',
  robots: { index: false, follow: true },
}

export default function TermsPage() {
  return (
    <Doc
      title="Terms"
      lead="Clipchain is a student project that runs on Solana devnet, a test network. Bounties are test SOL. It has no cash value."
      note="Last updated 24 December 2026. A lawyer has not reviewed this page yet."
      sections={[
        {
          id: 'who',
          title: 'Who can use it',
          body: <p>You must be 18 or older. By sending a clip you agree to these rules.</p>,
        },
        {
          id: 'clips',
          title: 'Your clips',
          body: (
            <>
              <p>A clip can be up to {MAX_CLIP_SECONDS} seconds and {MAX_CLIP_MB} MB, as MP4, MOV or WebM. Send only what you filmed and have the right to use.</p>
              <p>Do not send:</p>
              <ul>
                <li>intimate or sexual images of anyone, and never anything sexual involving a child</li>
                <li>people who can be recognised, or private places, without permission</li>
                <li>someone else&apos;s footage, or footage you were not allowed to record</li>
                <li>anything illegal, or anything staged by putting a person or animal in danger</li>
                <li>fake, edited or computer-made footage presented as real</li>
              </ul>
              <p>Your clip stays yours. You let us store it for up to {RETENTION_DAYS} days, or up to {SHARE_HOLD_DAYS} days more while a request to share it is waiting, or longer if the law requires us to keep it (a copy you choose to share stays until it is taken down), make copies of it in other formats, and send a copy to Google and TwelveLabs to be scored. The <Link href="/privacy">privacy page</Link> says what happens to it.</p>
            </>
          ),
        },
        {
          id: 'scores',
          title: 'Scores',
          body: (
            <>
              <p>A score is an opinion from two AI judges, and it can be wrong. It is not a promise that an event is rare, or that anything in the clip is true. A clip may be held for a person to check, or rejected. <Link href="/scoring">How scoring works</Link>.</p>
              <p>A copy of a clip that was already scored is refused. The first account or wallet to submit a file gets it, so we cannot settle who filmed it. There are daily limits on how many clips can be scored.</p>
            </>
          ),
        },
        {
          id: 'bounties',
          title: 'Bounties',
          body: (
            <ul>
              <li>A clip that scores {score(RULES.minScoreX10)} or more can claim a bounty, up to {short(bounty(100))} test SOL a clip and {DAILY_CAP_SOL} test SOL a day across everyone.</li>
              <li>Test SOL is for testing software. It cannot be sold or swapped for money through Clipchain.</li>
              <li>Claiming needs a Solana wallet. Each file can be paid once.</li>
              <li>Bounties may be paused, delayed or ended, for example if the test pool runs dry or someone is gaming it.</li>
              <li>A payment that has been sent cannot be reversed or removed.</li>
            </ul>
          ),
        },
        {
          id: 'sharing',
          title: 'Sharing',
          body: (
            <>
              <p>Clips are private by default. If you choose to share a result, anyone with the link can see it.</p>
              <p>If you choose to put a video in the public feed, you confirm that no one in it can be recognised without their permission, that it shows no private places, and that anyone can see it until you take it down. You let us show it on Clipchain under your chosen name until then. A person approves each clip first, and we can refuse or remove any clip.</p>
            </>
          ),
        },
        {
          id: 'removal',
          title: 'Getting removed',
          body: (
            <>
              <p>
                If a clip shows you, is yours or should not be here, <Link href="/report">report it</Link>. You don&apos;t need an account. A person reviews intimate-image and child-safety reports within 48 hours, and a clip your link matches is hidden, from Watch and from its result page, as soon as the report arrives. The one exception: an intimate-image report about a clip a person has already checked for that reason and kept. It stays up while they check again. Other reports are reviewed within 7 days.
              </p>
              <p>
                For a general question, <a href={`${REPO_URL}/issues`} target="_blank" rel="noopener noreferrer">open an issue on GitHub<span className="r-vh"> (opens in a new tab)</span></a>. Issues are public, so put nothing personal in them.
              </p>
            </>
          ),
        },
        {
          id: 'promises',
          title: 'No promises',
          body: (
            <>
              <p>The site and its Solana program have not been audited. Clipchain is provided as it is. It can break, change or shut down, and stored clips and results can be lost.</p>
              <p>Do not misuse it: no attacking the site, getting round its limits or using many accounts to drain the test pool. We can block anyone who does.</p>
              <p>If these terms change, the date at the top changes too.</p>
            </>
          ),
        },
      ]}
    />
  )
}
