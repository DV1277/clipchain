# Privacy

This describes what the code in this repo does, and what the AI providers' terms said on 16 December 2026. It is not legal advice.

**In short:** your video is stored privately and deleted after 30 days. If you pick part of a longer video, only that part is kept. A small copy goes to two AI companies. Your score and receipt are kept, and anyone with the link can open them. Payouts are public on Solana forever.

## Before you upload

- Upload only clips you filmed.
- Avoid clips that show identifiable people, private places, faces, number plates or documents. TwelveLabs' terms restrict uploading information about identifiable people.
- You must be 18 or older. Google's terms do not allow Gemini API apps that are aimed at, or likely to be used by, people under 18.

## What is stored

| Data | Kept for |
|---|---|
| The video | 30 days. Deleted at once if it is a duplicate or cannot be scored. An upload you never submit is deleted after about a day |
| One still picture from the clip | As long as the video |
| Title, category, optional location | No set limit |
| Score, receipt, file hash and frame fingerprints | No set limit. The fingerprints are used to spot copies |
| A hash of parts of the video you picked | No set limit. It is used to score each video only once, however it is cut |
| When you ticked the consent box, and the times you picked | No set limit |
| Wallet address, if you connect one | No set limit |
| A hash of your IP address, used for daily limits | About 2 days, then removed from the clip |
| The same hash, to count requests per hour | A few hours |
| Feedback answers | No set limit |

**If you pick part of a video.** Where your browser can, it cuts the video on your device and only the part you picked is sent. Where it cannot, the whole file is sent, our server cuts it, and the cut file replaces the original, which is deleted then. The copy can run a fraction of a second past the end you picked. If the cut fails, the original is deleted at once, like any clip that cannot be scored.

Expired data is cleaned up every 6 hours, so deletion can happen a few hours late. 30 days is the default (`CLIP_RETENTION_DAYS`). Our hosting providers may keep their own logs and backups.

There are no accounts, and the code has no analytics or advertising trackers. The website saves one note in your browser, to remember that you sent feedback.

## Who can see what

- **Your video** is never shown on the site. The person running Clipchain can watch it, for example when a clip is held for review.
- **Your receipt** can be opened by anyone with its link. It shows the title, category, location, score and what the models saw. If you were paid, it also shows your wallet and the transaction.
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

## Asking for deletion

There is no delete button yet. [Open an issue](https://github.com/DV1277/clipchain/issues) with the clip ID and ask for it to be removed. Issues are public, so do not include personal details. We can delete the video and the database record. We cannot delete Solana transactions or data held by the AI providers.
