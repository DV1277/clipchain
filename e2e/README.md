# End-to-end, accessibility, picture and speed tests

These drive a real browser against the real API and a production build of the website, all on one machine: your own computer or a CI runner. Nothing is sent anywhere: the database is embedded, clips are stored in a temp folder, the judges are faked (`ANALYZER=fake`) and so are payouts (`PAYOUT_MODE=fake`).

## Run

Node.js 22.18 or newer. Once:

```bash
npm --prefix backend ci
npm --prefix frontend ci
cd e2e
npm ci
npm run browsers      # Chromium, Firefox and WebKit, a few hundred MB
```

Then, from `e2e/`:

```bash
npm test
```

It builds the website, starts the API on port 4921 and the website on 3921, runs everything and stops both. Both ports must be free.

| Command | Runs |
|---|---|
| `npm test` | Everything |
| `npx playwright test --project=chromium` | The whole flow in one browser. Also `firefox`, `webkit` (stands in for Safari) |
| `npx playwright test --project=checks` | Accessibility and the saved pictures, in Chromium |
| `npx playwright test --project=speed` | Speed, in Chromium |
| `E2E_SKIP_BUILD=1 npx playwright test ...` | Reuses the last build of the website |
| `npm run test:update-snapshots` | Replaces the saved pictures, after a change to how a screen looks |
| `npx playwright show-report` | The last run, with traces and screenshots of failures |

The API's console from the last run is in `.api.log`.

## How long it takes

About 9 minutes for everything on a recent Apple laptop with nothing else running, including the build: 107 tests. The flow takes about 2 to 4 minutes per browser. On a busy computer it can be several times that.

On a Mac, a run that goes to sleep fails with timeouts. Start long runs with `caffeinate -i npm test`.

## In CI

The `e2e` job in `.github/workflows/ci.yml` runs on every push and pull request, as four jobs side by side. None of them needs a secret.

| Job | Runs |
|---|---|
| `e2e (chromium)` | The whole flow in Chromium |
| `e2e (checks)` | Accessibility and the screens of the verdict table, then speed |
| `e2e (firefox)` | The whole flow in Firefox |
| `e2e (webkit)` | The whole flow in WebKit |

- All three browsers run on every push. Side by side they take no longer than the slowest one, and the repo is public, so the minutes are free.
- Speed only reports. Timings on a shared runner are noisy, so it never fails the build. Its numbers are in the run's summary.
- When a job fails, download its `e2e-...` artifact. It holds the HTML report, with traces, and `.api.log`.
- Render deploys the API only when every check passes (`render.yaml`), so a failing job here holds back the deploy.

## What is where

| Folder | Covers (plan section 11) |
|---|---|
| `tests/flow` | Pick, trim, tick, feed, stages, verdict, "Lock it in", sign-in, claim, your chain, rename, delete, sign out, the one-time link, email codes, copies, bad files, resume, lost signal, permissions, keyboard only. In all three browsers |
| `tests/checks` | axe (WCAG 2.2 AA) on every page, step and sheet at two widths, 200% zoom, and one saved picture per row of the verdict table at 390 and 1440 |
| `tests/speed` | Largest paint, layout shift and script on a slowed phone profile, against the limits in section 8 |
| `server` | Starts the real API with its local folders in a temp folder |
| `support` | Videos, the test wallet, sample clips and the steps a person takes |

## Known misses

These are marked `test.fail`, so the run stays green while they last and turns red when one is fixed, as a reminder to remove the mark:

| Test | Why |
|---|---|
| Landing script under 120 KB | About 146 KB before the 3D. A blank Next and React page is already about 134 KB |
| `/score` script under 200 KB | About 215 KB |

The speed limits were measured on one computer. A faster or slower one can move a result across a limit.

## Things to know

- **Videos** are made as the tests run, from random grey blocks, so no two look alike to the duplicate check. The clips in `eval/` are never touched.
- **The test wallet** is left out of production builds, so the tests bundle the same file (`frontend/src/session/wallet/testWallet.ts`) and inject it into the page.
- **Choosing a verdict.** The fake judges go by the file's hash. A test that needs a certain verdict takes away the browser's video encoder, so the file arrives byte for byte, and pads it until its hash says so (`support/verdict.ts`). The other tests let the browser make its small copy, as it does for real people.
- **Limits.** Each test is a different visitor, with its own network address, through the same header the site uses on Vercel. The hourly and daily limits are left as they are, except the whole site's daily cap.
- **WebKit and resuming.** Playwright's contexts are like private windows, where WebKit cannot keep a video in IndexedDB, so the resume tests use a profile on disk there.
- **Saved pictures** were made on a Mac with Chromium. Other systems draw text differently, so each has its own: the Mac files have no suffix, the Linux ones end in `-linux`. There are no Linux pictures yet. Until there are, Linux (CI too) skips only the comparison and says so. The words, buttons and sideways scroll are still checked. See below to add them.
- **Speed numbers** depend on the computer. On a busy one, largest paint reads high. `E2E_CPU_SLOWDOWN=1` turns the processor slowdown off.

## Linux pictures

These need Docker. This command has not been tried yet. From the top of the repo:

```bash
docker run --rm --ipc=host --platform linux/amd64 \
  -v "$PWD":/work -w /work \
  -v /work/backend/node_modules -v /work/frontend/node_modules -v /work/frontend/.next -v /work/e2e/node_modules \
  mcr.microsoft.com/playwright:v1.66.1-noble \
  bash -c "npm --prefix backend ci && npm --prefix frontend ci && npm --prefix e2e ci && cd e2e && npm run test:update-snapshots"
```

The image's version must match `@playwright/test` in `e2e/package-lock.json`. The extra `-v` lines keep your own `node_modules` and build as they are. Look at the new `-linux.png` files before committing them. If they do not match on the runner, run the `checks` job in the same image.

## Not covered

Real phones, VoiceOver and TalkBack, real wallets and their browsers, installing the app, notifications, offline use through the service worker (the tests block it), Google and Apple sign-in, passkeys, real devnet payouts, hosted Postgres, a stopped worker, and Watch, sharing, reporting and the admin screens.
