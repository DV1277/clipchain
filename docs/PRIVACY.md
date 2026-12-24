# Privacy

This describes what the code in this repo does, and what the AI providers' terms said on 16 December 2026. It is not legal advice. The website's `/privacy` page is the short version and should say the same things.

**In short:** your video is stored privately and deleted after 30 days unless you share it or the law requires us to keep it. If you pick part of a longer video, only that part is kept. A small copy goes to two AI companies. Your score and receipt are kept, and anyone with the link can open them. Payouts are public on Solana forever. A signed-in person can download their data and delete it.

## Before you upload

- Upload only clips you filmed.
- Avoid clips that show identifiable people, private places, faces, number plates or documents. TwelveLabs' terms restrict uploading information about identifiable people.
- You must be 18 or older. Google's terms do not allow Gemini API apps that are aimed at, or likely to be used by, people under 18.

## What is stored about a clip

| Data | Kept for |
|---|---|
| The video (only the part you picked) | 30 days, or less if you delete it. Longer in the two cases under this table. Deleted at once if it is a duplicate or cannot be scored. An upload you never submit is deleted after about a day |
| One still picture from the clip | As long as the video |
| Title, and a category (old clips may also have a location) | No set limit |
| Score, receipt, file hash and frame fingerprints | No set limit. The fingerprints are used to spot copies |
| The one-score-per-video key: a hash of parts of the video you picked | No set limit. It is used to score each video only once, however it is cut |
| When you ticked the consent box, and the times you picked | No set limit |
| A hash of your IP address, used for daily limits | About 2 days, then removed from the clip |
| Keyed hashes of your account and, if you delete it, of how you signed in, also for daily limits | About 2 days, then removed from the clip. They stay that long after you delete the account, so deleting it does not reset the limit |
| The same hash, to count requests per hour | A few hours |
| Feedback answers | Until the clip is deleted |
| A report about a clip: what was written, the link given and any contact details. A copyright report also holds the reporter's name, postal address, phone, email, signature and which work is theirs | 1 year after the report is closed, then deleted (to be confirmed with the lawyer) |
| A report's ticket number, dates, category and outcome, and the audit log | No set limit |
| After a child-safety report is sent to NCMEC: the clip's files, its record, the account's handle, email and wallet addresses, and the report | 1 year from our report, apart from the account (to be confirmed with the lawyer). Then deleted |

**The two exceptions to 30 days.**

- **You share it.** While a request to share waits for a person, the video is kept up to 7 days more. If it goes into Watch, the shared copy stays until you take it down.
- **The law.** If a report says a child may be at risk, the files are kept while a person checks it, and they cannot be deleted then. If it is reported to NCMEC, they are kept for 1 year, even if you delete your account (to be confirmed with the lawyer). See [Reports](#reports).

**If you pick part of a video.** Where your browser can, it cuts the video on your device and only the part you picked is sent. Where it cannot, the whole file is sent, our server cuts it, and the cut file replaces the original, which is deleted then. The copy can run a fraction of a second past the end you picked. If the cut fails, the original is deleted at once, like any clip that cannot be scored.

Expired data is cleaned up every 6 hours, so deletion can happen a few hours late. 30 days is the default (`CLIP_RETENTION_DAYS`). The 7 extra days for a waiting request to share are fixed in the code (`SHARE_HOLD_DAYS`). If the request is still undecided after them, the video is deleted and the request is closed. Our hosting providers may keep their own logs and backups.

## Accounts

You can score one clip without signing in. To do that the site makes a **temporary account** and sets a cookie, so the clip is yours. When you sign in, its clips move to your account and it is deleted. A temporary account with no clip left in it is deleted after 7 days, with its sessions. One that holds a clip stays as long as the clip does.

What an account holds depends on how you sign in:

| Sign-in method | What is stored |
|---|---|
| Wallet | The wallet's address. You sign a message to prove it is yours. We never see your private key |
| Google or Apple | Your email address, the name and picture address the company passes on, your id there, and the tokens it sends back, which stay on the server |
| Email code | Your email address. The code is stored hashed and lasts 5 minutes |
| Passkey | Its public key, its name and what kind of device it is. Your face or fingerprint stays on your device |

It also holds a handle, if you choose one, and the wallets you have added.

**Sessions.** A cookie keeps you signed in for up to 30 days. Scripts cannot read it. No IP address or browser name is stored with a session. Signing out deletes it, and "sign out everywhere" deletes all of them.

**Wallets.** A wallet is added only after it signs a message. A wallet address is never used as your public name. Its owner can see it on a result; other visitors see only the transaction.

**Notifications.** They are optional. If you turn them on, we store what your browser gives us for sending them: an address at the browser maker's push service and the keys that encrypt messages to it. They are used only to say that your score is ready, that a person has decided, or that your bounty was sent.

## In your browser

The website keeps a few things on your own device: an upload that has not finished, the last video you fed in (so an upload can resume), the clip you are waiting on, and that you sent feedback. The code has no analytics or advertising trackers.

## Who can see what

- **Your video** is never shown on the site. The person running Clipchain can watch it, for example when a clip is held for review.
- **Your receipt** can be opened by anyone with its link. It shows the title, category, score and what the models saw, and the transaction if a bounty was paid.
- **After a report** that a clip is an intimate image, or that a child may be at risk, the result page and its share picture are hidden from everyone but you while a person checks it. They come back if the clip is kept. A clip that is taken down, for any reason, keeps them hidden. Pictures that another app has already copied stay there.
- **Payouts** are permanent public records on Solana devnet. They show the wallet, the amount, the clip's hash and its score. They cannot be deleted.

## AI providers

Both receive a smaller copy of the clip with its metadata removed, such as GPS location and device. Where your browser can, that copy is made on your own device, so the original file and its metadata never leave it. They still receive the picture and sound. They do not receive your title, location, category, wallet or filename from us.

### Google (Gemini API)

If the main Gemini model fails, the same copy is sent to a second Gemini model. Both are covered by the terms below.

- On the **paid** tier, Google says it does not use prompts or responses to improve its products. It logs them for a limited time to detect abuse.
- On the **free** tier, Google may use the content to improve its products, and people may review it.
- Google says it keeps prompts and outputs for 55 days for abuse monitoring.

Sources: [Gemini API terms](https://aistudio.google.com/docs/terms) (effective 23 March 2026), [usage policies](https://aistudio.google.com/docs/usage-policies).

### TwelveLabs

- Its terms allow it to use uploaded videos to train and improve its services, **unless the account owner opts out** in the account settings.
- We found no stated time limit for how long it keeps videos sent for analysis.

Sources: [terms of use](https://www.twelvelabs.io/terms-of-use) (updated 25 August 2026), [privacy policy](https://www.twelvelabs.io/privacy) (updated 12 January 2026).

### Settings on the live site

`TODO(launch)`: confirm that Gemini uses the paid tier and that the TwelveLabs training opt-out is on. **Until this line is replaced, assume that both companies may use clips to improve their products.**

## Reports

The 1 year for report details (`REPORT_DETAILS_YEARS` in `shared/watch.ts`) is **to be confirmed with the lawyer.** When it ends, contact details and free text are deleted from the report: the message, the link, the reviewer's note and the copyright notice. The audit log is never changed, so the reason an admin wrote when keeping a clip or refusing a share stays in it. A report under preservation waits until that ends.

While a child-safety report is open, the clip and the account cannot be deleted. Once one is sent to NCMEC, what has to be kept is held for 1 year (`PRESERVATION_YEARS`), apart from the account: deleting the clip or the account does not delete it, and it is not in the data download. 18 U.S.C. 2258A(h), as amended by the REPORT Act of 2024, sets one year. **To be confirmed with the lawyer.** See [MODERATION.md](MODERATION.md).

## Downloading your data

Signed in (not with a temporary account), you can download `clipchain-data.json` from `/api/me/export`. It has your account (handle, date, email, sign-in methods), wallets, clips with their receipts and payments, and feedback answers about your clips.

It leaves out anything held by law after a report, videos and still pictures (they are deleted after 30 days, or up to 37 while a request to share waits), fingerprints, sign-in secrets, scrambled IP addresses and feedback comments. Comments are left out because feedback is not tied to an account, so someone else may have written them.

## Deleting

Deleting is refused for a short time while a child-safety report is open. What the law makes us keep after one is not deleted with a clip or an account.

- **A clip.** Its video, still, title, score, receipt, category, location and feedback are removed. The record stays with the fingerprints, the one-score-per-video key, the times and any payment, so the same file cannot be paid twice.
- **Your account.** Every clip is deleted as above and no longer points to you. Your sign-in methods, sessions, wallets and claim links are removed. Payment records keep the wallet that was paid.

The API can do both (`DELETE /api/clips/:id` and `DELETE /api/me`). If the website has no button for you, [open an issue](https://github.com/DV1277/clipchain/issues) with the clip ID and ask. Issues are public, so do not include personal details. We cannot delete Solana transactions or data held by the AI providers.
