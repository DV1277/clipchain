# Architecture

| Part | Folder | Technology |
|---|---|---|
| Website | `frontend/` | Next.js, TypeScript, Tailwind CSS |
| API | `backend/` | Node.js 22.18+ running TypeScript directly, Express 4 |
| Accounts | `backend/src/auth/` | Better Auth, with our own Sign In With Solana |
| Database | `backend/src/db/` | Postgres, or embedded PGlite when `DATABASE_URL` is empty |
| Clip storage | `backend/src/storage/` | Any S3-compatible bucket, or local disk when `S3_BUCKET` is empty |
| Scoring | `backend/src/scoring/` | ffmpeg, Gemini, TwelveLabs |
| Payouts | `backend/src/payout/` | Solana transfer, or the bounty program |
| Bounty program | `onchain/` | Rust, Anchor. Deployed on devnet |
| Shared rules | `shared/` | Rarity classes, bounty formula and API types, read by both the API and the website |

By default the API is one process. It scores clips from a job queue (two at a time), settles payouts every 30 seconds, and every 6 hours deletes expired clips and old temporary accounts. With `SCORING_WORKER=separate` and a shared Postgres, scoring, deletion and notifications move to `npm run worker`, so the process that opens uploaded videos never holds the payout key.

## Clip lifecycle

```mermaid
stateDiagram-v2
  [*] --> awaiting_upload: POST /uploads
  awaiting_upload --> processing: POST /clips/:id/score
  processing --> scored
  processing --> needs_review
  processing --> duplicate
  processing --> unscorable
  processing --> error
  needs_review --> scored: person approves
  needs_review --> rejected: person rejects
```

1. The browser asks for an upload. The server picks a random storage name, so the original filename is never sent, and starts a multipart upload: parts of 8 MiB, or one part for a smaller file. Each part has its own link, which works for 1 hour and only for that part's length.
2. The browser sends the parts straight to the bucket, in any order. In local development it sends them to the API, to links that are signed and expire the same way.
3. To resume after a reload or a dropped connection, the browser asks what has arrived (`GET /uploads/:id`) and for fresh links (`POST /uploads/:id/parts`). To finish, it calls `/complete` with no body. The server lists the parts itself, so the browser never reads ETag headers, and checks that every part is there and that they add up to the declared size.
4. The browser sends `confirmed: true`, the trim points if it did not cut the video itself, and `sourceKey`, a sampled hash of the video that was picked (`POST /clips/:id/score`). No title, category or wallet is asked for.
5. The server checks the real file size and the daily limits, records when consent was given, and queues the clip. From here no upload link can change the file.
6. The worker downloads it and works out `upload_key`, the same sampled hash of the file that arrived. If another clip already holds that video (see [duplicate rules](#duplicate-rules)), this one ends here, before any AI.
7. With trim points, the worker cuts that part out: the pictures are copied untouched when the cut starts on a keyframe, and converted to the models' size otherwise. The length limit applies to the kept part. The cut file then replaces the upload and the original is deleted. It takes one still frame (JPEG, at most 720 pixels on the long side, stored privately).
8. An exact copy of an earlier clip is refused here, before any AI is used. Then the worker calls the AI models and, at the same time, fingerprints the clip. A near copy is refused when the result is saved, so it costs one AI call but is never paid. A copy made by the browser only has its metadata removed again; anything else is converted on the server, which takes about a minute instead of seconds. If the main Gemini model fails, a second Gemini model is tried before Gemini counts as unavailable.
9. When the models agree on how rare the clip is, their name for the event becomes its title. A title the owner typed is never replaced. The category they named picks the examples on the receipt.
10. The website checks the clip every 2 seconds until it is finished. `chewStage` says which real step it is on: `reading_frames` (download, cut and still), `hunting_copies` (fingerprint) or `weighing_odds` (the models and the score).

For local development, `ANALYZER=fake` replaces both models with made-up readings chosen by the file's hash, so the whole flow runs with no AI keys and no cost. The server refuses it when `NODE_ENV=production`.

A clip can be deleted while it is processing. The worker records a cut file or a still only for a clip that is still processing and not deleted, deletes what it wrote if not, asks no model about a deleted clip, and removes the clip's files again when its job ends.

Jobs are rows in the `jobs` table. A worker takes one with `FOR UPDATE SKIP LOCKED` and holds it with a 90-second lease that it renews every 30 seconds. If a worker stops mid-clip, the lease runs out and any worker takes the job over. After three attempts a clip is marked as `error`. A probe or conversion that runs out of time, or is killed by the host, is retried the same way: it says nothing about the video, so it never makes a clip `unscorable`.

## Accounts

The website passes `/api/*` on to the API (`API_ORIGIN` in `frontend/next.config.js`), so the browser talks to one address and the session cookie is first-party. Every request gets `req.userId` (or `null`) before any route sees it.

| Who | How they get an account | What moves to it |
|---|---|---|
| Not signed in, uploading | A temporary account, made by the first upload | |
| Wallet | Signs a one-time message. The first time, this makes the account | Clips sent in earlier with that address |
| Google, Apple, email code | Signs in. A passkey can be added afterwards | |
| Temporary, then signing in | As above | The temporary account's clips, then it is deleted |
| Signed in, then signing with another wallet | Signs an "add this wallet" message, not a sign-in one. The wallet is added. If it has its own account with clips, the person is asked first | Everything, after they confirm |

Guesses in Watch move with the clips. Where both accounts guessed one clip, the guess of the account that stays is kept.

Deleting a clip or an account removes the video, title and result. The row stays with the file fingerprints and any payment, so the same file cannot be paid again. It also still counts towards the daily limits ([how](SECURITY.md#draining-the-bounty-pool-or-the-ai-budget)).

A temporary account that is 7 days old and holds no clip is deleted with its sessions (`backend/src/clips/retention.ts`). An upload that can still be sent in counts as a clip.

## Who a request is from

Limits are counted per IP address, stored only as a keyed hash. The website forwards `/api` to the API, so the API would see the website's host as every caller. Vercel does send the visitor's address in `x-real-ip` and `x-forwarded-for`, but the API cannot believe those: its own proxy adds hops after them, the website's host has no fixed network to trust, and anyone can call the API directly with headers they made up.

So the website's proxy (`frontend/src/proxy.ts`) copies `x-real-ip` into `x-clipchain-client-ip` and adds `x-clipchain-proxy-secret`, the value of `PROXY_SECRET`. It overwrites both, whatever the browser sent. The API (`backend/src/lib/ip.ts`) uses the address only when the secret matches, then removes both headers. Every other request is judged by the address the trusted proxies report, as before. The address is passed on only on Vercel, which writes `x-real-ip` itself.

## API

All paths start with `/api`. Errors look like `{ "error": { "code": "...", "message": "..." } }`, except under `/api/auth`, which answers `{ "code": "...", "message": "..." }`. Request and response types for the account and claim routes are in `shared/account.ts`. The browser calls these on the website, which forwards them.

| Method and path | Purpose |
|---|---|
| `GET /health` | Server and database status |
| `GET /config` | Cluster, limits and bounty rules |
| `GET /stats` | Clips scored, payouts confirmed, SOL paid and wallets paid, counted from the database |
| `POST /uploads` | Start an upload with `contentType` and `size`. MP4, MOV and WebM are accepted |
| `GET /uploads/:id` | Which parts have arrived |
| `POST /uploads/:id/parts` | Fresh links for some parts |
| `POST /uploads/:id/complete` | Join the parts |
| `PUT /uploads/local/:clipId/parts/:n` | Receive one part. Local storage only |
| `POST /clips/:id/score` | Confirm, give trim points and start scoring |
| `GET /clips/:id` | Status, receipt and payout. Anyone with the ID can read it. Never includes the video. The wallet and the still frame are shown to the owner only |
| `GET /clips/:id/still` | The still frame. Owner only |
| `POST /feedback` | Say whether the score felt right |
| `/auth/*` | Google, Apple, email code, passkey, wallet (`/auth/siws/nonce`, `/auth/sign-in/siws`), sign out |
| `GET, PATCH, DELETE /me` | Profile and handle, delete the account |
| `GET /me/export` | Download your data as `clipchain-data.json`. Not for temporary accounts |
| `DELETE /me/methods/:kind/:id` | Remove a way to sign in, never the last one |
| `GET, POST, DELETE /me/wallets` | Wallets. `PUT /me/wallets/:address/primary`, `POST /me/wallets/join` |
| `GET /clips` | Your own clips, newest first, a page at a time |
| `PATCH, DELETE /clips/:id` | Rename or delete your clip |
| `POST /clips/:id/claim` | Pay a wallet verified on your account |
| `POST /handoffs`, `GET /handoffs/:code`, `POST /handoffs/:code/claim` | A one-time link to claim on another device |
| `GET, POST, DELETE /clips/:id/share`, `GET /shares` | Ask to put your clip in Watch, see where it stands, take it down |
| `GET /feed` | Watch, 10 clips at a time |
| `POST /clips/:id/call` | Guess `rare` or `seen`, then see the score |
| `POST /reports`, `GET /reports/:ticket` | Report a clip. No account needed |
| `/admin/*` | Queues and decisions. Admins only |

A clip that belongs to an account can only be uploaded to, scored and pictured by that account. To anyone else its upload looks like it does not exist. The request shapes are in [`shared/flow.ts`](../shared/flow.ts).

| Upload and scoring error | Status | Meaning |
|---|---|---|
| `clip_too_large` | 413 | The file is over the size limit |
| `clip_too_long` | 400 | The trim points keep more than the length limit |
| `link_expired` | 403 | The part link is old or altered (local storage; a bucket answers 403 itself) |
| `upload_incomplete` | 409 | Not every part has arrived |
| `size_mismatch` | 409 | The parts do not add up to the declared size |
| `upload_complete` | 409 | Parts were asked for after the file had arrived |
| `upload_missing` | 409 | No file, or the upload expired |
| `already_submitted` | 409 | The clip is already being scored or has been |
| `daily_limit_reached` | 429 | A daily limit, by account, address, wallet or whole site |
| `rate_limited` | 429 | An hourly limit on requests |

| Claim error | Status | Meaning |
|---|---|---|
| `bad_signature` | 401 | The signature does not match (one-time link) |
| `invalid_message` | 400 | The signed message is not the link's |
| `wallet_not_verified` | 403 | The wallet is not on your account |
| `not_found` | 404 | No such clip, or it is not yours |
| `already_claimed` | 409 | This clip was already paid |
| `clip_blocked` | 409 | An admin took the clip down after a report |
| `handoff_not_found` | 404 | The link is wrong, or a newer one replaced it |
| `handoff_expired`, `handoff_used` | 410 | The link is older than 10 minutes or was used |
| `not_eligible` | 422 | The clip cannot be paid |
| `daily_cap_reached` | 429 | The daily payout limit was reached |
| `payout_unavailable` | 503 | No key, no funds, or the network is down. Nothing was sent |

## Data model

| Table | Holds |
|---|---|
| `clips` | Upload details, owner, title, category, location, wallet, trim points, still frame, source keys, fingerprints, score, receipt, status, and for the daily limits whether it was sent before signing in and keyed hashes of who sent it |
| `claims` | One row per paid clip: wallet, amount, signature, status. `clip_id` and `clip_hash` are both unique |
| `claim_challenges` | Left from the old claim flow. Nothing writes to it now |
| `users`, `sessions`, `accounts`, `passkeys`, `verifications` | Better Auth: people, sign-ins and one-time values |
| `wallets` | Wallets proven by a signature, one primary per account |
| `handoffs` | One-time claim links, by the hash of their code |
| `rate_limits`, `auth_limit_hits` | Sign-in limits |
| `feedback` | Answers to the feedback questions |
| `app_settings` | The random salt used to hash IP addresses |
| `shares` | One per shared clip: state, title, place, the copy's file names, who decided |
| `calls` | One guess per person per clip |
| `reports` | Ticket, clip, reason, details, contact, copyright notice, due time, state, and for NCMEC the report number and how long to keep |
| `preservations` | Clips held for child safety: the copies of their files, and the record taken when reported |
| `audit_log` | Who did what, and when. Add only |
| `request_limits` | Hourly request counts per limit and hashed IP address, shared by every server |

Scores are stored as whole tenths (8.7 is `87`) and amounts as lamports, so no money maths uses decimals.

## Watch

The public feed, in `backend/src/watch/`, off until `SHARING_OPEN` and `WATCH_OPEN` are `true`. Request and response types are in [`shared/watch.ts`](../shared/watch.ts).

```mermaid
stateDiagram-v2
  [*] --> asked: owner asks
  asked --> live: person approves, then the copy is made
  asked --> refused: person refuses, or nobody decides in time
  live --> asked: urgent report, hidden
  live --> taken_down: owner or admin
  refused --> asked: owner asks again
  taken_down --> asked: owner asks again
```

1. The owner asks. The share waits as `asked`.
2. A person approves. That queues a `copy` job in the same `jobs` table as scoring. The worker makes a 720p H.264 file with no metadata and a poster frame, stores them privately beside the originals, then publishes them to the public store. Only then is the share `live`. After three failed tries it goes back to the queue with the reason.
3. The private copy lets a hidden clip be restored after the original is deleted (30 days). Taking a clip down deletes both copies.
4. Every 10 minutes the worker sweeps: it deletes files that should be gone and queues copies that have no job.

**Waiting requests and retention.** A clip that is waiting to go into Watch for the first time keeps its original up to `SHARE_HOLD_DAYS` (7, in `shared/watch.ts`) past `delete_after`. After that the original is deleted as usual. A request nobody has decided by then is closed as `refused`, decided by `system`, with the reason (`backend/src/clips/retention.ts`).

The feed lists `live` shares, newest first, never two in a row from one person. Examples do not count as a person, so any number of them can follow one another. There is no order by score: it would show which clips beat which before a guess. It is read from the database a page at a time: the cursor names the last clip shown and, when one person's clips are waiting their turn, how far it has read and where their wait began, all by watch ID. Items carry their own ID, not the clip's. Hiding, keeping, approving and going live each lock the clip's row before deciding (`backend/src/watch/lock.ts`).

**Urgent reports.** Intimate-image and child-safety reports hide the clip at once: from Watch, and its result page (`/clip/[id]`, its data and its share picture) from everyone but the owner. Keeping or closing brings both back once no other such report is hiding the clip. Once a person has **kept** a clip against an intimate-image report, a later one still gets a ticket, a 48 hour deadline and the top of the queue, but hides nothing (`reports.after_keep`). A child-safety report always hides, kept before or not. Closing a report gives no such protection.

**Take downs.** An admin's take down, for any reason, stops the clip being shared again or paid, and hides its result page from everyone but the owner for good (`backend/src/watch/hidden.ts`).

**Child safety.** A clip with an open child-safety report is held: deleting it or the account is refused, retention skips it, and its files are copied under `preserved/`. The admin action **Reported to NCMEC** takes the clip out for good, moves the files under `preserved/`, records the clip and account in `preservations` and sets `reports.preserve_until` a year ahead. The retention job deletes both when that passes (`backend/src/watch/preserve.ts`, [MODERATION.md](MODERATION.md)).

**Report details.** A year after a report is closed, the retention job deletes its contact details and free text, and keeps the ticket, clip ID, category, dates and outcome.

**Flashing.** While scoring, and again on the copy if that was missed, the worker looks for more than three large brightness swings in any second over at least an eighth of the picture, and sets `clips.flashes`.

**Examples.** `npm run example -- <file> --title --credit --licence --source` imports an openly licensed clip. It is scored like any other, marked as an example, credited and never paid.

**Admins.** `npm run admin -- grant <handle or email>` (and `revoke`). Held clips follow the same rules in the admin queue as in `npm run review`.

A separate worker needs the public store's settings, and the same `VAPID_*` and `BOUNTY_*` values as the API. It sends the notifications. It never writes `claims` or `wallets` and never holds a payout key, but it does read `claims`, and it writes more than `clips` and `jobs`: the full list of grants is in [DEPLOY.md](DEPLOY.md#optional-score-clips-in-a-separate-worker).

## Claims, and why the signature is saved before sending

The risk is paying twice. Suppose the server sends SOL and crashes before recording it. After a restart the claim looks unpaid, so it pays again.

A Solana transaction's signature is known as soon as it is signed, before it is sent. So the order is:

1. **Reserve.** In one locked database transaction: check who is asking (the clip's owner with a wallet verified on their account, or a one-time link), check the daily cap and create the claim.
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

Two clips match if their files are identical (SHA-256), their frame fingerprints are at least 85% similar, or they come from the same video.

**Same video.** A clip is known by two hashes of sampled bytes (`SOURCE_KEY` in [`shared/flow.ts`](../shared/flow.ts)): `upload_key`, of the file that arrived, and `source_key`, which the browser declares for the video that was picked (`upload_key` if it declares none). A new clip is refused as a duplicate, of kind `source`, if either of its keys equals either key of a clip that is being processed or blocks by the table below. The worker checks and records the keys under one lock, so two parts of one video cannot both get through. A person cannot approve a held clip once another from its video has been scored.

| Earlier clip | Blocks a new copy? |
|---|---|
| Scored | Yes, even if the score was too low to be paid |
| Rejected by a person | Yes |
| Held for review | Yes, unless it was held only because Gemini or TwelveLabs was unavailable |
| Failed, unscorable or itself a duplicate | No |

Without this, the same file could be sent again and again until it scored higher. Clips marked as demo are left over from the old website: they are never paid, never checked and block nothing.

The file and frame checks run twice: before the AI models are called, and again under a lock when the result is saved. This covers two copies that arrive at the same time. The same-video check runs once, before the models.

**Retried jobs.** A trimmed clip is marked `trim_applied` in the same statement that points it at the cut file, so a job that runs again uses that file and does not cut it a second time.

Near-duplicate search compares each new clip with every earlier one. That is fine for thousands of clips, not for millions.
