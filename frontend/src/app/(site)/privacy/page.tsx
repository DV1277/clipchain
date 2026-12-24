// NOT REVIEWED BY A LAWYER. Kept out of search engines until one has read it.
// Open legal items (OVERHAUL.md section 10). The public feed must not open
// until all of them are done:
//  1. TAKE IT DOWN Act: a report route that works without an account, removal
//     within 48 hours of a valid request, reasonable effort to remove copies,
//     a tracking number. (/report is built. A
//     lawyer has not read it or the steps behind it.)
//  2. Child abuse material: report known cases to NCMEC, turn on scanning for
//     the public storage address and confirm it covers this setup, write down
//     the steps. (Holding files and a draft of the steps, docs/MODERATION.md,
//     are built. No lawyer has read them, and there is no scanning.)
//  3. Copyright: publish a takedown route and register a DMCA agent.
//  4. A person approves every clip before it goes public.
//  5. These pages: today's consent covers analysis only, not publishing.
//  6. AI providers: confirm the Gemini paid tier and the TwelveLabs training
//     opt-out. Until then the page must keep saying to assume they may train.
// Also open: advice for countries outside the US, a private contact address,
// and how long still frames are kept.
import type { Metadata } from 'next'
import Link from 'next/link'
import { Doc, Table } from '@/site/Doc'
import { MAX_CLIP_SECONDS, REPO_URL, RETENTION_DAYS } from '@/site/rules'
import { PRESERVATION_YEARS, REPORT_DETAILS_YEARS, SHARE_HOLD_DAYS } from '@shared/watch.ts'

export const metadata: Metadata = {
  title: 'Privacy | Clipchain',
  description: 'What happens to your clip: who watches it, what is stored, for how long, and what cannot be deleted.',
  robots: { index: false, follow: true },
}

const out = (href: string, label: string) => (
  <a href={href} target="_blank" rel="noopener noreferrer">
    {label}
    <span className="r-vh"> (opens in a new tab)</span>
  </a>
)

export default function PrivacyPage() {
  return (
    <Doc
      title="Privacy"
      lead={`Your video is private unless you choose to share it. It is deleted after ${RETENTION_DAYS} days unless you share it or the law requires us to keep it. A small copy goes to Google and TwelveLabs to be scored. Payments on Solana are public and cannot be removed.`}
      note="Last updated 24 December 2026. A lawyer has not reviewed this page yet. Some features it describes may not be switched on yet."
      sections={[
        {
          id: 'before',
          title: 'Before you send',
          body: (
            <>
              <p>Picking a video does not send it. It leaves your device when you press the button to feed it in, after you tick this box:</p>
              <p className="s-callout">
                <b>I filmed this and I&apos;m 18+.</b> AI services (Google, TwelveLabs) watch it. Private. Deleted after {RETENTION_DAYS} days unless you share it or the law requires us to keep it.
              </p>
              <p>Those two exceptions:</p>
              <ul>
                <li>
                  <b>You share it.</b> While you wait for a person to check it, we can keep the video up to {SHARE_HOLD_DAYS} days longer. If it goes into Watch, the shared copy stays until you take it down.
                </li>
                <li>
                  <b>The law.</b> If a report says a child may be at risk, we keep the files while a person checks it, and you can&apos;t delete them then. If we report it to the authorities, we keep them for {PRESERVATION_YEARS} year, even if you delete your account.
                </li>
              </ul>
              <ul>
                <li>Send only clips you filmed yourself.</li>
                <li>Leave out clips that show people who can be recognised, private places, faces, number plates or documents. TwelveLabs&apos; terms restrict sending information about identifiable people.</li>
                <li>You must be 18 or older. Google&apos;s terms do not allow Gemini apps aimed at, or likely to be used by, people under 18.</li>
              </ul>
            </>
          ),
        },
        {
          id: 'watches',
          title: 'Who watches it',
          body: (
            <>
              <p>
                Two AI services score your clip. Each gets a smaller copy, at most {MAX_CLIP_SECONDS} seconds, with details such as GPS location and device removed. Where your browser can, it makes that copy on your own device. The picture and sound are still in it. We do not send them your title, location, category, wallet or file name.
              </p>
              <h3>Google (Gemini API)</h3>
              <ul>
                <li>On the paid tier, Google says it does not use what is sent to improve its products.</li>
                <li>On the free tier, Google may use it to improve its products, and people may review it.</li>
                <li>Google says it keeps prompts and outputs for 55 days to watch for abuse.</li>
              </ul>
              <p>
                Sources: {out('https://aistudio.google.com/docs/terms', 'Gemini API terms')} and {out('https://aistudio.google.com/docs/usage-policies', 'usage policies')}.
              </p>
              <h3>TwelveLabs</h3>
              <ul>
                <li>Its terms allow it to use uploaded videos to train and improve its services unless the account owner opts out.</li>
                <li>We found no stated time limit for how long it keeps videos sent for analysis.</li>
              </ul>
              <p>
                Sources: {out('https://www.twelvelabs.io/terms-of-use', 'terms of use')} and {out('https://www.twelvelabs.io/privacy', 'privacy policy')}.
              </p>
              <p className="s-callout">
                We have not yet confirmed that this site uses Google&apos;s paid tier, or that the TwelveLabs training opt-out is on. Until this paragraph changes, assume both companies may use clips to improve their products.
              </p>
              <p>The person who runs Clipchain can also watch your video, for example when a clip is held for review.</p>
            </>
          ),
        },
        {
          id: 'stored',
          title: 'What is stored',
          body: (
            <>
              <Table
                caption="What is stored and for how long"
                head={['What', 'Kept for']}
                rows={[
                  ['The video: only the part you picked. If you trimmed it, the rest is never kept', `${RETENTION_DAYS} days, or less if you delete it or ask us to. If you have asked to put it in Watch and nobody has decided yet, we keep it up to ${SHARE_HOLD_DAYS} days more. Then it is deleted and the request is closed. Kept longer if the law requires it (see below). Deleted at once if it is a duplicate or cannot be scored. An upload you never submit is deleted after about a day.`],
                  ['A still frame from your clip, shown only to you', 'Deleted with the video.'],
                  ['When you ticked the box, and which part of the video you picked', 'No set limit.'],
                  ['Title, category and, if given, location', 'No set limit.'],
                  ['Score, what the judges said, file hash, frame fingerprints and a short code for the video you picked from', 'No set limit. These are how copies, and second clips cut from one video, are spotted.'],
                  ['Wallet address, if you connect one', 'No set limit.'],
                  ['A scrambled form of your network address, for daily limits', 'About 2 days, then removed from the clip.'],
                  ['If you delete your account: scrambled forms of its sign-in details on your clips from the last day or two, so deleting and starting again does not reset the daily limits', 'About 2 days.'],
                  ['Feedback you give on a score', 'No set limit.'],
                  ['A report you send about a clip: what you wrote, the link you gave and, if you add it, how to reach you. A copyright report also holds your name, postal address, phone, email and signature, and which work is yours. Only the person who reviews reports sees these.', `${REPORT_DETAILS_YEARS} year after the report is closed, then deleted. This period is still to be confirmed with a lawyer.`],
                  ['The ticket number of a report, its dates, its category and what was decided', 'No set limit.'],
                  ['Files and records we must keep by law after a report about a child’s safety', `${PRESERVATION_YEARS} year from our report to the authorities, apart from your account. This period is still to be confirmed with a lawyer.`],
                ]}
              />
              <p>Expired data is cleared every few hours, so deletion can run a little late. Our hosting companies may keep their own logs and backups.</p>
            </>
          ),
        },
        {
          id: 'signin',
          title: 'If you sign in',
          body: (
            <>
              <p>If sign-in is switched on, you can score one clip before signing in, and it moves to your account when you do.</p>
              <ul>
                <li>With a wallet: we keep its address. You sign a message to prove it is yours. We never see your private key.</li>
                <li>With Google or Apple: we receive your email address and whatever basic profile details that company shows you it will share, and we keep the sign-in keys that company gives us for your account.</li>
                <li>With an email code: we keep your email address.</li>
                <li>With a passkey: we keep its public half. Your face or fingerprint stays on your device.</li>
              </ul>
              <p>Feeding in a clip before signing in makes a temporary account for this browser, kept with a cookie. Signing in uses the same kind of cookie and keeps you signed in for up to 30 days. Scripts cannot read it. A temporary account with nothing in it is deleted after 7 days. Your wallet address is never used as your public name.</p>
              <p>You can download what we hold about your account as a file from your account page.</p>
            </>
          ),
        },
        {
          id: 'sees',
          title: 'Who sees it',
          body: (
            <>
              <p>Anyone with the link to a result can open it: title, category, score, what the judges saw and, if a bounty was paid, the transaction. The transaction shows the wallet that was paid.</p>
              <p>A report that a clip is an intimate image, or that a child may be at risk, hides the result page from everyone but you while a person checks it. It comes back if they keep the clip. If a person takes a clip down, for any reason, its result page stays hidden from everyone but you.</p>
              <h3>If you choose to share</h3>
              <ul>
                <li>&quot;Send the result&quot; shows the score, level and reasons. It never shows your video.</li>
                <li>&quot;Put it in Watch&quot; would show your video to everyone, under a name you choose, after a person approves it. The shared copy is a new file with location and device data removed. It stays until you take it down, even after your original is deleted.</li>
              </ul>
              <p>Nothing is shared unless you pick one of these.</p>
            </>
          ),
        },
        {
          id: 'alerts',
          title: 'Notifications',
          body: (
            <p>
              If you turn on notifications, we keep the address your browser gives us for sending them. There are three kinds: your score is ready, a person has decided, your bounty was sent. No promotions. You can turn each one off.
            </p>
          ),
        },
        {
          id: 'counting',
          title: 'Counting and tracking',
          body: (
            <p>
              There are no advertising or third-party analytics trackers. If we count steps, such as how many clips were picked, scored or claimed, we count them in our own database. Your browser keeps small notes for the site to work, such as whether you already sent feedback, and keeps the last video you fed in until its upload finishes, so a dropped connection can pick up where it stopped. It also keeps a copy of your clip list and your last 50 results so they open without a connection. Signing out clears that copy.
            </p>
          ),
        },
        {
          id: 'forever',
          title: 'What stays',
          body: (
            <p>
              Payments are permanent public records on Solana devnet, the test network. They show the wallet, the amount, the clip&apos;s file hash and its score. Nobody can delete them. If you delete a paid clip, we keep its fingerprint so it cannot be paid twice.
            </p>
          ),
        },
        {
          id: 'delete',
          title: 'Delete it',
          body: (
            <>
              <p>If your account page offers a delete button, it removes the video, title and result. If there is no button for you, or the clip is someone else&apos;s, <Link href="/report">report it</Link>. You don&apos;t need an account.</p>
              <p>We can delete the video and our record. We cannot delete Solana transactions or what the AI companies hold.</p>
              <p>Sometimes a clip or an account can&apos;t be deleted right away. What the law makes us keep is held apart from your account, and stays for its period even if you delete the account.</p>
              <p>
                For a general question, {out(`${REPO_URL}/issues`, 'open an issue on GitHub')}. Issues are public, so put no personal details in them. See also the <Link href="/terms">terms</Link>.
              </p>
            </>
          ),
        },
      ]}
    />
  )
}
