# Architecture

| Part | Folder | Technology |
|---|---|---|
| Website | `frontend/` | Next.js, TypeScript, Tailwind CSS |
| API | `backend/` | Node.js 22.18+ running TypeScript directly, Express 4 |
| Database | `backend/src/db/` | Postgres, or embedded PGlite when `DATABASE_URL` is empty |
| Clip storage | `backend/src/storage/` | Any S3-compatible bucket, or local disk when `S3_BUCKET` is empty |
| Scoring | `backend/src/scoring/` | ffmpeg, Gemini, TwelveLabs |
| Payouts | `backend/src/payout/` | Solana transfer, or the bounty program |
| Bounty program | `onchain/` | Rust, Anchor. Deployed on devnet |
| Shared rules | `shared/` | Rarity classes, bounty formula and API types, read by both the API and the website |

By default the API is one process. It scores clips from a job queue (two at a time), settles payouts every 30 seconds and deletes expired clips every 6 hours. With `SCORING_WORKER=separate` and a shared Postgres, scoring and deletion move to `npm run worker`, so the process that opens uploaded videos never holds the payout key.

## Clip lifecycle

```mermaid
stateDiagram-v2
  [*] --> awaiting_upload: POST /uploads
  awaiting_upload --> processing: POST /clips/:id/process
  processing --> scored
  processing --> needs_review
  processing --> duplicate
  processing --> unscorable
  processing --> error
  needs_review --> scored: person approves
  needs_review --> rejected: person rejects
```

1. The browser makes the small copy of the clip that the models watch (see [SCORING.md](SCORING.md)), using the phone's or computer's own video hardware, and removes its metadata. If the browser cannot, it uploads the original instead.
2. The browser asks for an upload. The server picks a random storage name, so the original filename is never sent. The link works for 10 minutes and only for the declared size and type.
3. The browser uploads straight to the bucket. In local development it uploads to the API.
4. The browser sends the title, category, optional location and wallet. A `null` wallet means demo mode.
5. The server checks the real file size and the daily limits, then queues the clip.
6. It downloads the clip and checks that it is a video of 60 seconds or less. An exact copy of an earlier clip is refused here, before any AI is used. Then it calls the AI models and, at the same time, fingerprints the clip. A near copy is refused when the result is saved, so it costs one AI call but is never paid. A copy made by the browser only has its metadata removed again; anything else is converted on the server, which takes about a minute instead of seconds. If the main Gemini model fails, a second Gemini model is tried before Gemini counts as unavailable.
7. The website checks the clip every 2 seconds until it is finished.

Jobs are rows in the `jobs` table. A worker takes one with `FOR UPDATE SKIP LOCKED` and holds it with a 90-second lease that it renews every 30 seconds. If a worker stops mid-clip, the lease runs out and any worker takes the job over. After three attempts a clip is marked as `error`.

## API

All paths start with `/api`. Errors look like `{ "error": { "code": "...", "message": "..." } }`.

| Method and path | Purpose |
|---|---|
| `GET /health` | Server and database status |
| `GET /config` | Cluster, limits and bounty rules |
| `GET /stats` | Clips scored, payouts confirmed, SOL paid and wallets paid, counted from the database |
| `POST /uploads` | Start an upload with `contentType` and `size`. MP4, MOV and WebM are accepted |
| `PUT /uploads/local/:clipId` | Receive the file. Local storage only |
| `POST /clips/:id/process` | Submit details and start scoring |
| `GET /clips/:id` | Status, receipt and payout. Anyone with the ID can read it. Never includes the video |
| `POST /claims/challenge` | Get a message to sign |
| `POST /claims` | Send the signature and claim the bounty |
| `POST /feedback` | Say whether the score felt right |

| Claim error | Status | Meaning |
|---|---|---|
| `bad_signature` | 401 | The signature does not match |
| `wallet_mismatch` | 403 | A different wallet submitted the clip |
| `already_claimed` | 409 | This clip was already paid |
| `challenge_expired` | 410 | The message is older than 5 minutes or was used |
| `not_eligible` | 422 | The clip cannot be paid |
| `daily_cap_reached` | 429 | The daily payout limit was reached |
| `payout_unavailable` | 503 | No key, no funds, or the network is down. Nothing was sent |

## Data model

| Table | Holds |
|---|---|
| `clips` | Upload details, title, category, location, wallet, fingerprints, score, receipt, status |
| `claims` | One row per paid clip: wallet, amount, signature, status. `clip_id` and `clip_hash` are both unique |
| `claim_challenges` | Messages waiting to be signed |
| `feedback` | Answers to the feedback questions |
| `app_settings` | The random salt used to hash IP addresses |

Scores are stored as whole tenths (8.7 is `87`) and amounts as lamports, so no money maths uses decimals.

## Claims, and why the signature is saved before sending

The risk is paying twice. Suppose the server sends SOL and crashes before recording it. After a restart the claim looks unpaid, so it pays again.

A Solana transaction's signature is known as soon as it is signed, before it is sent. So the order is:

1. **Reserve.** In one locked database transaction: use up the challenge, check the daily cap and create the claim.
2. **Sign** the transfer without sending it.
3. **Save the signature**, only if the claim does not have one yet. If two requests race, one wins and the other drops its unsent transfer.
4. **Send**, then follow the status.

After a crash, the saved signature can be looked up. A new transfer is allowed only if the network rejected the old one, or if the old one was never seen and can no longer be accepted. Restarting never sends a payment by itself. The owner has to claim again.

This has been tested on the embedded database only. The locks use standard Postgres features, but they have not been tested against a hosted Postgres yet.

## Payout modes

**Treasury (default).** The server sends a transfer from its own wallet, with a memo containing the clip's hash and score.

**Program.** The server sends the clip's hash and score to the bounty program. The program works out the amount itself and pays from its vault. It creates one claim account per clip hash, so a second payment for the same hash fails on chain. It also enforces the minimum score, the maximum payout and a daily cap, and the admin can pause it or withdraw.

The program was deployed to devnet on 16 December 2026 as [`Bz9o6jYs6rkBYTSRDZdCX8znMF9ghjqXbY7mNXhDKxZR`](https://explorer.solana.com/address/Bz9o6jYs6rkBYTSRDZdCX8znMF9ghjqXbY7mNXhDKxZR?cluster=devnet). It made its first payouts on 17 December 2026, both for public-domain NASA test clips. The first was [0.06561 SOL for an eclipse clip that scored 8.1](https://explorer.solana.com/tx/4G2HzkvhJGU1aBR5smFRnUh28edUxaz7G55YJREK1ZpJBmcfXubU7WZDkZwze2QoidjsAqkScLQ4jVnr6KmxQfU9?cluster=devnet), claimed by a script. The second was 0.04761 SOL for a rocket launch that scored 6.9, claimed through the website with a Phantom wallet. The server and website ran on a developer's computer.

The day before, the whole flow ran on a local Solana validator with the live AI models. Two public-domain NASA clips scored 8.1 and 6.9, the program paid each the exact amount, and a second claim was refused. That was a local test, not a devnet payout.

The formula exists in both `backend/src/payout/formula.ts` and the program. Before paying, the server compares the two amounts and refuses if they differ.

## Duplicate rules

Two clips match if their files are identical (SHA-256) or their frame fingerprints are at least 85% similar.

| Earlier clip | Blocks a new copy? |
|---|---|
| Scored, with a wallet | Yes, even if the score was too low to be paid |
| Rejected by a person | Yes |
| Held for review | Yes, unless it was held only because Gemini or TwelveLabs was unavailable |
| Demo, failed, unscorable or itself a duplicate | No |

Without this, the same file could be sent again and again until it scored higher. Demo clips are not checked, so trying a clip without a wallet does not cost you the bounty.

The check runs twice: before the AI models are called, and again under a lock when the result is saved. This covers two copies that arrive at the same time.

Near-duplicate search compares each new clip with every earlier one. That is fine for thousands of clips, not for millions.
