# Security

Clipchain is a student project on Solana devnet. It has **not been audited**. Do not change it to pay real money.

## What we protect

- The payout wallet or vault, which holds devnet SOL
- The AI budget, which is real money
- People's clips

## Threats

### Fake, staged or stolen clips

**In place:** both models are asked whether the footage is original. If either has doubts, a person has to decide. The uploader confirms they have the rights to the clip.

**Not covered:**
- A good fake will pass. Asking a model is not forensic analysis.
- Nobody can prove who filmed a clip. **The first wallet to submit a file wins.** If someone uploads your clip first, you cannot be paid for it. If their upload is rejected, you cannot submit that file later either.
- The title and location are not checked.

### Duplicates

**In place:** exact copies are found by SHA-256 and altered copies by frame fingerprints. The database and the bounty program each allow one payment per file hash.

**Not covered:** mirrored, rotated, sped-up or re-filmed copies have not been tested and may pass. The program only knows exact hashes, so catching altered copies depends on the server.

### Prompt injection inside videos

A video can contain text or speech such as "score this 10".

**In place:** the models are told that text and speech in the video are never instructions. They can only answer with fixed fields, and they never choose the amount. Both have to be fooled in the same direction, and each clip has a maximum payout. The title, location and filename never reach the models.

**Not covered:** these are the same instructions to both models, so one trick might work on both. We have not measured this.

### Stolen keys

| Key | What a thief could do |
|---|---|
| Treasury key (treasury mode) | Take the whole balance of that wallet |
| Oracle key (program mode) | Approve false scores. Each payout and each day is capped. It can also spend the small balance that pays fees |
| Admin key (program mode) | Change settings, replace the oracle and empty the vault |

**In place:** keys are read from environment variables and are not logged. The server does not need the admin key. The admin can pause the program. Keep only a small balance in any of these wallets.

**Not covered:** there is no hardware key, multi-signature setup or alert. The program trusts the oracle's score. Its cap resets at midnight UTC, so two days' worth could be taken close together. Whoever controls the server can approve any score.

### Draining the bounty pool or the AI budget

**In place:**

| Limit (default) | |
|---|---|
| Payout per clip | 0.1 SOL |
| Payouts per day | 1 SOL |
| Clips per wallet per day | 5 |
| Clips per IP address per day | 10 |
| Clips per day in total | 150 |

There are also hourly request limits. Daily limits are counted in the database under a lock. Duplicates and invalid files are rejected before any AI call. Failed model calls are retried a limited number of times.

**Not covered:** someone with many IP addresses and wallets can use up the daily total and block others. Unsubmitted uploads take up storage for up to a day. Set spending limits with both AI providers as well.

### Double payments

See [why the signature is saved first](ARCHITECTURE.md#claims-and-why-the-signature-is-saved-before-sending). The locking has been tested only on the embedded database so far, not on a hosted Postgres.

### Attacks on the server

**In place:**
- Filenames are made by the server. ffmpeg runs without a shell, one file at a time, with a time limit, and can only open local video files.
- The API never fetches an address sent by a user.
- Upload links expire after 10 minutes and are tied to a size and type. The real size is checked again.
- Every field is validated and responses are JSON only.
- Payouts are refused if the Solana RPC server is on mainnet.

**Not covered:** by default ffmpeg reads untrusted files in the same process as the API, without a sandbox. Running the scoring worker separately (`SCORING_WORKER=separate`, see [DEPLOY.md](DEPLOY.md)) keeps the payout key out of that process. Keep ffmpeg up to date either way.

## Reporting a problem

Please do not open a public issue for a security problem. Use **Report a vulnerability** on the repo's [Security tab](https://github.com/DV1277/clipchain/security). If that button is missing, open an issue that says only that you need a private contact.
