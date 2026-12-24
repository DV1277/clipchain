# Deploying Clipchain

This sets up the same stack the project is designed for: Cloudflare R2 for clips, Neon for Postgres, Render for the API and Vercel for the website. It takes about an hour the first time. Steps were checked against each provider's documentation on 16 December 2026, and the request headers on 22 December 2026. Dashboards change, so button names may differ slightly.

Use devnet only. The API refuses to start with `SOLANA_CLUSTER` set to mainnet, and refuses to pay if the RPC server is on mainnet.

**Cost:** Render's free plan is enough to test; its smallest paid service, which never sleeps, is $7 a month. R2, Neon and Vercel have free plans that are enough to start. The two AI providers charge per clip. See [ECONOMICS.md](ECONOMICS.md).

You will collect these values as you go. Keep them in a password manager, not in the repo.

| Value | From step |
|---|---|
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | 1 |
| `DATABASE_URL` | 2 |
| `GEMINI_API_KEY`, `TWELVELABS_API_KEY` | 3 |
| `ORACLE_SECRET_KEY` (or `TREASURY_SECRET_KEY` in treasury mode) | 4 |
| API address (`https://....onrender.com`) | 5 |
| `PROXY_SECRET` (Render makes it) | 5 |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APPLE_CLIENT_ID`, `APPLE_CLIENT_SECRET` (optional) | 6 |
| Website address | 6 |

## 1. Cloudflare R2 (clip storage)

**Create the bucket**

1. Sign in at [dash.cloudflare.com](https://dash.cloudflare.com) and open **R2 object storage**. Add a payment method if asked.
2. Select **Create bucket**. Name it, for example, `clipchain-clips`. Keep the **Standard** storage class.
3. Leave public access off. Clips should never be public.

**Create an access key for this bucket only**

4. Go back to **R2 object storage** > **Overview**. Under **Account Details**, select **Manage** next to **API Tokens**.
5. Select **Create Account API token**.
6. Under **Permissions**, choose **Object Read & Write**. Limit the token to your one bucket.
7. Create the token. Copy the **Access Key ID** and **Secret Access Key** now. The secret is shown once.
8. Your endpoint is `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`. The account ID is in the R2 overview. Do not add the bucket name to it.

**Add the CORS rule**

Browsers upload straight to R2, so R2 has to allow your website. Without this rule every upload fails.

9. Open the bucket, then **Settings**. Under **CORS Policy**, select **Add CORS policy**.
10. On the **JSON** tab, paste this, with your own website address. Use the exact origin: `https://`, no path, no trailing slash.

```json
[
  {
    "AllowedOrigins": ["https://YOUR-SITE.vercel.app"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["Content-Type"],
    "MaxAgeSeconds": 3600
  }
]
```

11. Select **Save**. Come back and edit this after step 6, when you know the real address.

Videos are sent in parts with `PUT`, straight from the browser, so `PUT` must be allowed for the site's origin. No `ExposeHeaders` entry is needed: the browser never reads the `ETag` of a part, because the API lists the parts itself. Part links need no extra headers; `Content-Type` is allowed in case a browser adds one.

**Add a safety net for deletion (recommended)**

The API deletes clips after `CLIP_RETENTION_DAYS`, or up to 7 days later while a request to share one is waiting (`SHARE_HOLD_DAYS`). A bucket rule still deletes them if the API is switched off.

12. In the same **Settings** page, under **Object Lifecycle Rules**, select **Add rule**. Set the prefix to `clips/` and delete objects 38 days after upload (`CLIP_RETENTION_DAYS`, plus the 7 extra days, plus one). A shorter rule would delete videos that are still waiting to be checked.

   **No rule may cover `preserved/`,** and no rule without a prefix may delete objects: that folder holds what has to be kept after a child-safety report (see [MODERATION.md](MODERATION.md)).
13. Add the same rule for the prefix `stills/`, which holds one frame of each clip.
14. Check that unfinished multipart uploads are aborted automatically. R2 has a rule for this by default (7 days). The API already aborts them after a day, so this only matters if it is switched off.

Sources: [CORS](https://developers.cloudflare.com/r2/buckets/cors/), [API tokens](https://developers.cloudflare.com/r2/api/tokens/), [lifecycle rules](https://developers.cloudflare.com/r2/buckets/object-lifecycles/).

## 2. Neon (database)

1. Sign in at [console.neon.tech](https://console.neon.tech) and create a project. Pick a region close to your Render region (step 5 uses Oregon unless you change it).
2. Select **Connect**. Choose the branch, database and role.
3. Copy the connection string. Use the direct one, without `-pooler` in the hostname. The API is a single server that keeps its own small pool. It looks like this:

```text
postgresql://role:password@hostname/database?sslmode=require
```

The API creates its tables when it starts.

The free plan sleeps after 5 minutes without queries and wakes on the next one. Source: [Neon pricing](https://neon.com/pricing), [connecting](https://neon.com/docs/get-started/connect-neon).

## 3. AI keys

1. **Gemini:** create a key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey), in a project with billing turned on. On the free tier Google may use clips to improve its products and people may review them, and the free tier may not be offered to users in the EEA, the UK or Switzerland. Set a spending limit.
2. **TwelveLabs:** create a key in the TwelveLabs dashboard. Then open your account settings and opt out of training. It is on by default.

[PRIVACY.md](PRIVACY.md) explains why both of these matter. If you skip them, change that page to match.

## 4. Solana devnet wallet

**Program mode** (`PAYOUT_MODE=program`) is what `render.yaml` uses. It pays from the Anchor program's vault and needs `ORACLE_SECRET_KEY` and `BOUNTY_PROGRAM_ID`. Clipchain's own program is live on devnet as `Bz9o6jYs6rkBYTSRDZdCX8znMF9ghjqXbY7mNXhDKxZR`, but it only accepts payouts signed by its oracle key. To run your own copy, deploy it with your own keys first: see [onchain/README.md](../onchain/README.md#deploy-to-devnet).

The vault pays the bounties and the oracle wallet pays the fees, so both need devnet SOL. Check them with `node onchain/scripts/status.js`.

**Treasury mode** (`PAYOUT_MODE=treasury`) is the simpler alternative if you have no program. It pays with a plain transfer from a wallet. Make a new wallet that is only used for this. From the `backend` folder, after `npm install`:

```bash
node -e 'const {Keypair}=require("@solana/web3.js");const k=Keypair.generate();console.log("address:",k.publicKey.toBase58());console.log("secret:",JSON.stringify([...k.secretKey]))'
```

The second line is the value for `TREASURY_SECRET_KEY`. Anyone who has it can spend the wallet's balance.

Then send devnet SOL to the address from [faucet.solana.com](https://faucet.solana.com). It allows 2 requests every 8 hours. Each payout is between 0.036 and 0.1 SOL with the default settings.

## 5. Render (API)

1. Push the repo to GitHub.
2. In the [Render dashboard](https://dashboard.render.com), select **New** > **Blueprint**.
3. Select **Connect** next to the repo. Name the Blueprint and choose the branch. Render reads `render.yaml`.
4. Render asks for each secret. Fill them in from your list. For values you do not have yet:
   - `FRONTEND_URL`: use `http://localhost:3000` for now. You will fix it in step 6.
   - `PUBLIC_API_URL`: leave empty. It is only used when clips are stored on local disk.
   - `GOOGLE_*` and `APPLE_*`: leave empty for now. Step 6 explains them.
   - `ORACLE_SECRET_KEY`: the key that your program accepts payouts from. `render.yaml` uses program mode and already contains the id of Clipchain's own program, so change that id if you deployed your own. For treasury mode, edit `render.yaml` as its comment says.
5. Select **Deploy Blueprint**.
6. When it is live, open `https://YOUR-API.onrender.com/api/health`. You should see `"database":"ok"` and `"cluster":"devnet"`.

Render makes two secrets itself. `BETTER_AUTH_SECRET` signs sign-in cookies; the API will not start in production without it, and changing it signs everyone out. `PROXY_SECRET` is shared with the website: open the service's **Environment** page and copy its value for step 6.

Good to know:

- Render only asks for the secrets once. Later changes are made in the service's **Environment** page.
- Never set `ANALYZER=fake` on a server. It makes up scores, and the API refuses to start with it when `NODE_ENV=production`.
- Hourly request limits and daily limits are both counted in the database, so two servers count together.
- `render.yaml` uses the free plan, for testing. It sleeps after 15 minutes without traffic, takes about a minute to wake, and has a tenth of a CPU, so clips the server has to convert take several times longer. Before real users, change `plan` to `0.5c-512mb` ($7 a month), the smallest paid plan; Render applies the change when it syncs the Blueprint.
- The browser makes the small video copy, so the server's work per clip is light. In a container with that plan's limits (half a CPU, 512 MB) and a real Postgres, phone-style clips were scored 14 to 15 seconds after the upload, using at most 111 MB. Most of that is the two AI models.
- Browsers that cannot convert video upload the original, and the server converts it: about a minute for a 20-second 1080p clip, about 3 minutes for 60 seconds of 1080p or 15 seconds of 4K. If many clips arrive that way, change `plan` to `1c-2g` ($25 a month, billed by the second), which roughly halves those times.
- The embedded PGlite database does not fit in 512 MB, which is why production needs `DATABASE_URL`.
- Clips are converted one at a time with one thread, which is what keeps memory low. On a server with more processors, raise `VIDEO_THREADS`.
- Deploys wait for CI to pass (`autoDeployTrigger: checksPass`).
- Outbound traffic is limited to 5 GB a month on the Hobby workspace, then $0.15 per GB. The API sends a small copy of each clip to both AI providers, at most about 16 MB in total for a 30-second clip.

Sources: [Blueprints](https://render.com/docs/infrastructure-as-code), [Blueprint fields](https://render.com/docs/blueprint-spec), [free plan](https://render.com/docs/free), [bandwidth](https://render.com/docs/outbound-bandwidth).

### Optional: score clips in a separate worker

The API can leave scoring to a second process, so the process that opens uploaded videos never holds the payout key. It costs a second Render service (about $7 a month).

1. In `render.yaml`, remove the `#` from the `clipchain-worker` block and set `SCORING_WORKER` to `separate` on the API.
2. Give the worker the same `DATABASE_URL`, `S3_*`, `GEMINI_*`, `TWELVELABS_*`, `VAPID_*`, `BOUNTY_*`, `MAX_CLIP_BYTES` and `MAX_CLIP_SECONDS` values as the API, and `S3_PUBLIC_BUCKET` and `PUBLIC_MEDIA_URL` if Watch is on. Render only asks for `sync: false` values when a Blueprint is first made, so for a service added later, type them into its **Environment** page. Never give it `ORACLE_SECRET_KEY` or `TREASURY_SECRET_KEY`.
3. Deploy. The API's log says clips are scored by the separate worker, and the worker's log lists the clips it picked up.

**Notifications.** One kind of process sends them: the one that runs the pipeline. That is the API by default, and only the worker with `SCORING_WORKER=separate`, including the "bounty sent" ones the API queues. So the worker needs `VAPID_*` to send, and the API needs the same pair to accept subscriptions.

**Optional: a database login of its own.** The worker can use a login that cannot touch wallets or sign-ins, or write a claim. Run this as the database's owner, after the API has started once, and put that login in the worker's `DATABASE_URL`:

<!-- worker-grants -->
```sql
CREATE ROLE clipchain_worker LOGIN PASSWORD 'choose-a-long-one';
GRANT USAGE ON SCHEMA public TO clipchain_worker;
GRANT SELECT ON schema_migrations, claims, push_settings TO clipchain_worker;
GRANT SELECT, UPDATE ON clips, shares TO clipchain_worker;
GRANT SELECT (ticket, clip_id, reason, state, decided_at, preserve_until, redacted_at),
  UPDATE (contact, details, url, note, copyright, cybertip_report, redacted_at) ON reports TO clipchain_worker;
GRANT SELECT (clip_id, files, saved_at), INSERT (clip_id, files, saved_at), UPDATE (files, saved_at), DELETE ON preservations TO clipchain_worker;
GRANT INSERT ON audit_log TO clipchain_worker;
GRANT USAGE ON SEQUENCE audit_log_id_seq TO clipchain_worker;
GRANT SELECT, INSERT, UPDATE ON jobs TO clipchain_worker;
GRANT USAGE ON SEQUENCE jobs_id_seq TO clipchain_worker;
GRANT SELECT, INSERT, UPDATE, DELETE ON notification_outbox TO clipchain_worker;
GRANT SELECT, UPDATE, DELETE ON push_subscriptions TO clipchain_worker;
GRANT SELECT, DELETE ON claim_challenges, request_limits TO clipchain_worker;
-- Only to delete old temporary accounts. No email or handle can be read.
GRANT SELECT (id, is_temporary, created_at), UPDATE (updated_at), DELETE ON users TO clipchain_worker;
```

The worker cannot create tables, so after an update with a new migration it keeps restarting until the API has applied it. A migration that adds a table the worker uses needs a new line here. If you made this login before migration 009, run the `audit_log`, `reports` and `preservations` lines: without them the worker deletes no videos. It can blank what people wrote in reports, but not read it.

## 6. Vercel (website)

The browser only ever talks to the website. Next.js forwards `/api/*` to the API (the rewrite in `frontend/next.config.js`), so sign-in cookies are first-party. Videos are the exception: they go straight to R2.

1. In [Vercel](https://vercel.com/new), import the GitHub repo.
2. Set **Root Directory** to `frontend`. This matters: the repo root is not a website. It can only be set here, not in a `vercel.json` file, which is why the repo does not have one. Leave **Include files outside the root directory in the Build Step** turned on (the default): the website reads the `shared/` folder next to it.
3. Check that the framework is **Next.js**. Leave the build settings alone.
4. Under **Environment Variables**, add:

   | Name | Value |
   |---|---|
   | `API_ORIGIN` | `https://YOUR-API.onrender.com`, no `/api` and no trailing slash |
   | `PROXY_SECRET` | The value Render made in step 5 |
   | `NEXT_PUBLIC_SITE_URL` | The website's address. Add it after the first deploy if you do not know it yet |

   Leave `NEXT_PUBLIC_API_URL` unset. It defaults to `/api`, and pointing it at the API's own address breaks sign-in. `NEXT_PUBLIC_SOLANA_RPC_URL` is optional and defaults to the public devnet server.
5. Select **Deploy** and copy the website address.
6. Put that address in three places:
   - Render: service > **Environment** > `FRONTEND_URL`, for example `https://clipchain.vercel.app`, no trailing slash. Save and redeploy.
   - R2: the `AllowedOrigins` value in the CORS rule from step 1.
   - Vercel: `NEXT_PUBLIC_SITE_URL`. Redeploy.

`NEXT_PUBLIC_` values are built into the site, and so is the address in `API_ORIGIN`'s rewrite. If you change one, redeploy. Never give a secret a `NEXT_PUBLIC_` name.

**About `PROXY_SECRET`.** The API sees Vercel as the caller of every forwarded request. `frontend/src/proxy.ts` therefore sends the visitor's address with this secret, and the API counts limits per visitor ([why](ARCHITECTURE.md#who-a-request-is-from)). If it is missing or differs, everyone shares one set of limits. It needs two things from Vercel, both the default: **Automatically expose System Environment Variables** on, and no other proxy in front of Vercel (with Cloudflare, keep the DNS record "DNS only"). The proxy runs on every `/api` request, which counts towards Vercel's usage.

To change the Root Directory later: project **Settings** > **Build and Deployment** > **Root Directory**. Sources: [Root Directory](https://vercel.com/docs/builds/configure-a-build#root-directory), [external rewrites](https://vercel.com/docs/routing/rewrites), [request headers](https://vercel.com/docs/headers/request-headers).

### Sign-in providers

Wallet and passkey sign-in work with no setup. Passkeys are tied to the host name in `FRONTEND_URL`, so choose your domain before people add them.

- **Google:** create an OAuth client of type web application. Redirect URI: `<FRONTEND_URL>/api/auth/callback/google`. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in Render.
- **Apple:** needs an Apple Developer account. Return URL: `<FRONTEND_URL>/api/auth/callback/apple`. Set `APPLE_CLIENT_ID` (the Services ID) and `APPLE_CLIENT_SECRET` (a token signed with your Apple key, which expires, so renew it) in Render.
- **Email codes:** off in production. There is no setting for a sender: one has to be added in code, as an `emailSender` passed to `createApp` (see `backend/src/auth/email.ts`).

## 6b. Netlify (website), instead of Vercel

The live site runs on Netlify at `cryptoisnotdead.tech`. Use either Vercel or Netlify, not both.

1. In Netlify, add a site from the GitHub repo, branch `main`, with **Base directory** `frontend`. The build command, publish folder, Node version and the Next.js plugin come from `frontend/netlify.toml`, which wins over the dashboard.
2. Under **Site configuration** > **Environment variables**, add:
   - `API_ORIGIN`: the Render address, for example `https://clipchain-api.onrender.com`. Read when the site is built, so redeploy after changing it.
   - `PROXY_SECRET`: the same value as on Render.
   - `CLIENT_IP_HEADER`: `x-forwarded-for`. Netlify adds the visitor's address to the end of that header, after anything the browser sent, and the website passes on only that last entry. (`x-nf-client-connection-ip` does not reach the website's proxy on Netlify.) Without it every visitor shares one set of limits.
   - `NEXT_PUBLIC_SITE_URL`: `https://cryptoisnotdead.tech`.
   Do not set `NEXT_PUBLIC_API_URL`.
3. **Domain management**: add the domain. At the registrar, the apex `A` record points to Netlify's load balancer (`75.2.60.5`) and `www` is a `CNAME` to the site's `netlify.app` name. Netlify issues the certificate.
4. On Render, set `FRONTEND_URL` to `https://cryptoisnotdead.tech` (no trailing slash). Wallet sign-in messages name this domain, so it must match the address people use.

The website's proxy (`src/proxy.ts`) runs as a Netlify edge function on every request. Sources: [Next.js on Netlify](https://docs.netlify.com/frameworks/next-js/overview/), [file-based configuration](https://docs.netlify.com/configure-builds/file-based-configuration/), [external DNS](https://docs.netlify.com/domains-https/custom-domains/configure-external-dns/).

## 7. Custom domain (optional)

**Website**

1. In the Vercel project, open **Settings** > **Domains** and select **Add Existing**. Enter the subdomain, for example `clipchain.example.com`.
2. Vercel shows a `CNAME` value that is unique to your project. At your DNS provider, add a `CNAME` record with the name `clipchain` and that value.
3. Wait until Vercel shows the domain as valid.
4. Update `FRONTEND_URL` in Render and `AllowedOrigins` in R2 to the new address.

**API**

5. In Render, open the service > **Settings** > **Custom Domains** and select **Add Custom Domain**. Enter, for example, `api.clipchain.example.com`.
6. Add a `CNAME` record that points to your `....onrender.com` address. Remove any `AAAA` record for that name.
7. Select **Verify** in Render.
8. Update `API_ORIGIN` in Vercel, then redeploy the website.

Sources: [Vercel domains](https://vercel.com/docs/domains/working-with-domains/add-a-domain), [Render DNS](https://render.com/docs/configure-other-dns).

## 8. Check it works

- [ ] `/api/health` reports the database as ok
- [ ] From a phone, upload a short clip and reach a score, signed out
- [ ] Sign in, and the clip is still yours
- [ ] With a devnet wallet, claim a payout and open it on Explorer
- [ ] Claiming the same clip again is refused
- [ ] Uploading the same file again is marked as a duplicate
- [ ] The API's log does not warn that `PROXY_SECRET` is not set
- [ ] Limits count you, not Vercel. Run both commands from one computer. The `ratelimit` header of the second shows one request fewer left than the first (`r=19`, then `r=18`). Two equal numbers mean the website is not passing your address on

```bash
curl -4 -si -X POST https://YOUR-SITE/api/feedback -H 'Origin: https://YOUR-SITE' -H 'Content-Type: application/json' -d '{}' | grep -i '^ratelimit:'
curl -4 -si -X POST https://YOUR-API.onrender.com/api/feedback -H 'Content-Type: application/json' -d '{}' | grep -i '^ratelimit:'
```

## After the first deploy: check whose address the API sees

Do this before inviting people. Every limit per IP address depends on it.

The API finds the caller by walking back through `X-Forwarded-For` past networks it trusts (`backend/src/lib/ip.ts`). Those include Cloudflare's published ranges, because Render has Cloudflare in front of it. Cloudflare's ranges are also where other people's Cloudflare Workers call from, so a caller who goes through their own Worker may be able to write any address into `X-Forwarded-For` and be believed. That has not been tried against Render, and the list should not be changed blind: without the ranges, everyone could look like the same few Cloudflare servers and share one set of limits.

1. From your own computer, send the request below twice with two different made-up addresses. The `ratelimit` header should show one fewer left the second time (`r=19`, then `r=18`). Two equal numbers mean a caller can choose their address.
2. See what Render appends: log `req.headers['x-forwarded-for']` and `req.headers['cf-connecting-ip']` for your own request, deploy, read them, and remove the line again. Addresses should not stay in logs.
3. Repeat step 1 from a throwaway Cloudflare Worker that calls the same URL, then delete the Worker. If the numbers are equal there, the trust list is not enough.
4. If so, `CF-Connecting-IP`, which Cloudflare itself sets, is the value to use instead, provided step 2 shows that it arrives and that a made-up one sent by you is overwritten.

```bash
curl -4 -si -X POST https://YOUR-API.onrender.com/api/feedback -H 'X-Forwarded-For: 203.0.113.7' -H 'Content-Type: application/json' -d '{}' | grep -i '^ratelimit:'
```

## Reviewing held clips

Some clips wait for a person to decide. Run the review tool on your own computer, in `backend/`, with the production `DATABASE_URL` and `S3_*` values in your environment:

```bash
npm run review -- list
npm run review -- show <id>
npm run review -- approve <id> <score>
npm run review -- reject <id> "<reason>"
```

It never sends money. `show` gives a private link to the video, which for a trimmed clip is only the part that was scored. Check often, because the video is deleted after 30 days by default.

The database locking has been tested on the embedded database only so far, not on a hosted Postgres. Before you invite people, test a double claim on your deployment.

## If something fails

| Symptom | Likely cause |
|---|---|
| Upload fails at once, with a CORS error in the browser console | `AllowedOrigins` in R2 does not exactly match the site address, or `PUT` is not allowed |
| Sign-in or scoring fails with `forbidden_origin` | `FRONTEND_URL` in Render does not exactly match the site address |
| Every `/api` call fails on the live site | `API_ORIGIN` was missing or wrong when Vercel built the site. Fix it and redeploy |
| Visitors hit limits together | `PROXY_SECRET` differs between Render and Vercel, or one of the Vercel conditions in step 6 is not met |
| The API stops at startup with a message about S3 keys | `S3_BUCKET` is set but a key is missing |
| Claims return `payout_unavailable` | The payout key is missing, or the wallet or vault is out of devnet SOL |
| Claims return `daily_cap_reached` | The daily limit was hit. See `BOUNTY_DAILY_CAP_LAMPORTS` |
