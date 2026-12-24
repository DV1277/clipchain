# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

People who just filmed something unusual on their phone (weather, wildlife, the sky, sport, accidents of timing) and want to know whether it is special. They are often outdoors with one hand free. Most know nothing about crypto. A smaller group are Solana users who already have Phantom or Solflare and expect crypto conventions.

## Product Purpose

Clipchain scores how rare a short clip is, shows why, and pays a bounty in devnet SOL when it is rare enough. Success means a stranger can drop a clip, understand the score without help, and claim the bounty without being confused about whether it is real money.

## Positioning

Two AI models judge the clip independently. A score is only automatic when they agree, and disagreements go to a person. Every paid clip is recorded on Solana by its file hash, so each clip pays once. The public promise is "Proof of Rare".

## Operating Context

- Phone first: film, then score from the camera roll. Desktop is for browsing, sharing and review.
- Installable as a web app on Android and iPhone. iPhone web apps cannot connect wallet apps directly and do not share storage with Safari.
- Sign-in is wallet first (Phantom, Solflare), with Google, Apple, email code and passkey beside it. A wallet is only required to claim.
- Clips are private by default and deleted after 30 days unless the owner shares them or the law requires them to be kept. Sharing to the public feed is opt-in and approved by a person first.
- Runs on Solana devnet only. Payouts are test SOL with no cash value.

## Capabilities and Constraints

- Clips up to 60 seconds and 100 MB, MP4, MOV or WebM.
- Scoring: Google Gemini and TwelveLabs each name the event and its frequency class. Five levels: Common, Uncommon, Rare, Extreme, Once in a lifetime. Bounties start at 6.0: score × score × 0.001 SOL, at most 0.1 SOL a clip and 1 SOL a day.
- Duplicates are refused by exact hash and by frame fingerprints.
- Payouts come from an Anchor program on devnet that refuses a second payment for the same file hash.
- Terms: "test SOL" (never "earnings", "profit", "token" or "invest"), "claim", "block" for a scored clip, "your chain" for a person's clips, "the machine" for the scorer.
- The AI providers are named only where the law and honesty need it: the consent box before upload, the privacy page, and technical details.

## Brand Commitments

- Name: Clipchain. Existing logo mark in `frontend/public/logo.png`.
- Loud, over-the-top techno, crypto and matrix identity on the landing page, feed and verdict. The owner rejected a calm, minimal direction as corporate.
- Calm and plain wherever money, consent, errors or settings are involved.
- Voice: short, dry, sure of itself, like a techno flyer. Loud lines always sit next to one plain instruction.
- An unrelated token presale uses the ClipChain name, so never use token or "$" wording.

## Evidence on Hand

- Two real devnet payouts: 0.06561 SOL (eclipse, score 8.1) and 0.04761 SOL (rocket launch, 6.9). The first transaction is linked in `README.md`.
- A 60-clip accuracy test in `eval/REPORT.md` and `docs/SCORING.md`. Same level as one person's label on 43% of 58 scored clips, within one level on 74%. Three of four targets were missed. Do not overstate accuracy.
- Public-domain and CC0 test clips with real scores, listed in `eval/manifest.csv`. They may be shown with credit but must never be used in the feed or for tuning.
- No users, testimonials, press or usage totals yet. Do not invent any. Totals stay hidden until 100 clips are scored.

## Product Principles

1. Show value before asking for anything: one clip can be scored before signing in.
2. Never show a number the system did not measure.
3. Loud outside, plain inside: spectacle around the task, never on top of it.
4. Nobody loses work: uploads resume, scores are kept, every failure has a next step.
5. Honest about money: "test SOL, no cash value" wherever an amount appears.

## Accessibility & Inclusion

WCAG 2.2 AA. Every 3D or animated element has a text equivalent, reduced motion gives still images, nothing flashes more than three times a second, and every drag has a tap and keyboard alternative. Users must be 18 or older.
