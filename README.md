# Clipchain

Upload a short clip of something rare. Two AI models judge how rare it is, you see exactly why it got its score, and a clip that scores high enough can claim a bounty in devnet SOL.

Devnet is Solana's test network. **Devnet SOL has no cash value**, and Clipchain does not support mainnet.

| | |
|---|---|
| Live site | `TODO(launch)` |
| Demo video | `TODO(launch)` |
| Bounty program on devnet | [`Bz9o6jYs6rkBYTSRDZdCX8znMF9ghjqXbY7mNXhDKxZR`](https://explorer.solana.com/address/Bz9o6jYs6rkBYTSRDZdCX8znMF9ghjqXbY7mNXhDKxZR?cluster=devnet) |
| Example payout on Solana Explorer | [0.06561 devnet SOL for a score of 8.1](https://explorer.solana.com/tx/4G2HzkvhJGU1aBR5smFRnUh28edUxaz7G55YJREK1ZpJBmcfXubU7WZDkZwze2QoidjsAqkScLQ4jVnr6KmxQfU9?cluster=devnet), for a NASA test clip |

## How a clip gets its score and payout

1. **Upload.** Choose a video. No wallet or account is needed to get a first score. The scored part can be up to 60 seconds, and the file up to 100 MB.
2. **Check.** The server confirms the file is a video and compares it with earlier clips. Copies are rejected, including most re-encoded ones.
3. **Score.** Gemini and TwelveLabs watch the clip separately. Each names the event and picks one of five classes, from common to once in a lifetime. Fixed maths turns their answers into a score from 0 to 10.
4. **Receipt.** You see what each model saw, how far they agreed, and every step of the maths.
5. **Claim.** If a clip scores 6.0 or more, you sign in, add a wallet by signing a message with it, and claim. The server then sends the bounty to that wallet and links the transaction.

If the models are more than one class apart, if one of them gives no answer, or if either doubts that the clip is original footage, nothing is paid automatically. A person can then approve or reject it.

The bounty is `score² × 0.001` SOL, so 6.0 pays 0.036 and 9.0 pays 0.081. Details: [docs/SCORING.md](docs/SCORING.md).

```mermaid
flowchart LR
  B["Browser"] -- "1. clip, in parts" --> S[("Clip storage<br/>R2 or local disk")]
  B -- "2. score, claim" --> W["Website<br/>Next.js"]
  W -- "/api" --> A["API<br/>Express"]
  A -- "reads clip" --> S
  A <--> D[("Postgres<br/>or PGlite")]
  A -- "small copy" --> G["Gemini"]
  A -- "small copy" --> T["TwelveLabs"]
  A -- "3. bounty" --> C["Solana devnet"]
```

## Quick start

You need Node.js 22.18 or newer. Nothing else: the database is embedded, clips are stored on your disk, and `ANALYZER=fake` stands in for the AI models, so it costs nothing.

```bash
git clone https://github.com/DV1277/clipchain.git
cd clipchain
npm run install:all
cp backend/.env.example backend/.env
```

In `backend/.env`, set:

```
ANALYZER=fake
```

Then start the API and the website:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and choose a video. It goes up in parts, is checked against earlier clips, gets a made-up score and receipt, and has its own page. Different files land on different scores, and some are held for review ([below](#reviewing-held-clips)). The same file a second time is a duplicate.

For the rest of the flow:

- **Sign in** with a wallet, an email code or a passkey. Locally the email code is printed in the API's output. Google and Apple need your own client ids.
- **Claim** a bounty with a devnet key in the server: see [step 4 of the deployment guide](docs/DEPLOY.md#4-solana-devnet-wallet). Devnet SOL is free from the faucet. Without a key, scoring works and claims are refused.
- **Real scores:** set `ANALYZER=live` with a [Gemini API key](https://aistudio.google.com/apikey) and a [TwelveLabs](https://www.twelvelabs.io) API key. Each clip then uses quota from both.

### Settings

Every setting is explained in [backend/.env.example](backend/.env.example) and [frontend/.env.example](frontend/.env.example). The defaults work for local use.

## Tests

```bash
npm test        # API, scoring maths, duplicates and payouts. No network or keys needed
npm run build   # type-checks and builds the website
```

The payout program has its own tests. They need Rust and the Solana CLI:

```bash
cd onchain
cargo build-sbf
cargo test
```

CI runs all three on every pull request.

## Scoring evaluation

We compared the scores with one person's labels on 60 clips. **Three of four targets were missed**: the ranking agreed only moderately with the person (0.56, target 0.7), and 6 of 23 clips they called common would have been paid. Copies were caught reliably. Read the [results and limits](docs/SCORING.md#results).

```bash
node eval/fetch.js          # download and cut the clips (not stored in this repo)
node eval/label/server.js   # label them yourself
node eval/run.js            # score them, using quota from both AI providers
node eval/report.js         # write eval/REPORT.md
```

## Reviewing held clips

From `backend/`:

```bash
npm run review -- list
npm run review -- show <id>
npm run review -- approve <id> <score>
npm run review -- reject <id> "<reason>"
```

This never sends money: an approved clip is claimed by its owner as usual. For the live site, run it with the production `DATABASE_URL` and `S3_*` values. With the embedded database, stop the server first. Review clips before their video is deleted, which is after 30 days by default.

## Deployment

The project is set up for Render (API), Vercel (website), Neon (Postgres) and Cloudflare R2 (clips). [docs/DEPLOY.md](docs/DEPLOY.md) has every step, including the R2 CORS rule.

## Security and limits

- Devnet only. The code and the program have not been audited.
- The AI models can be wrong together, and they cannot reliably detect staged or generated footage.
- Nobody can prove who filmed a clip. The first person to submit a file wins.
- The server decides the score, so whoever controls the server controls payouts, up to the daily cap in program mode.
- The database locking that prevents double payments has been tested on the embedded database only, not yet on a hosted Postgres.

More in [docs/SECURITY.md](docs/SECURITY.md). What is stored and who receives your clip: [docs/PRIVACY.md](docs/PRIVACY.md).

## Not built yet

- Mainnet or real-money payouts
- NFTs, a marketplace or royalties
- Bounties funded by anyone other than the project
- Sign-in and claim screens on the website. The API for them is in place
- A web page for reviewers (review is a command-line tool)
- Reliable detection of fake or AI-generated video
- A mobile app

## More documentation

[Architecture](docs/ARCHITECTURE.md) · [Scoring](docs/SCORING.md) · [Security](docs/SECURITY.md) · [Privacy](docs/PRIVACY.md) · [Economics](docs/ECONOMICS.md) · [Deployment](docs/DEPLOY.md) · [Contributing](CONTRIBUTING.md)

## History

Dhairya Vashist built Clipchain alone at DiamondHacks in April 2026, where it won Best Use of Solana. That version simulated its payouts: the transaction ID was made up in the browser, and no SOL moved. Its README also described an Anchor program, NFTs, a marketplace and a GPU server that did not exist.

It is being rebuilt with a Solana microgrant run by Major League Hacking (MLH). This README describes what is in the repo now.

## Licence

[MIT](LICENSE)
