# Economics

What Clipchain costs to run, and what real bounties would cost. Prices were checked on **16 December 2026**. Nothing here is a forecast of users or income.

## Assumptions

- A 30-second clip. The largest allowed, 60 seconds, costs about 1.5 times as much to score.
- Gemini reads about 6,400 tokens per clip (2 frames a second at 70 tokens each, 32 tokens per second of sound, and the question) and writes about 2,000, including its thinking. **This is an estimate**, not a measurement.
- TwelveLabs writes about 400 tokens. One 30-second test video used 321.
- No retries, which cost extra.
- 1 SOL = $55.85, the [Coinbase spot price](https://api.coinbase.com/v2/prices/SOL-USD/spot) that day. It is used only to show what the same bounties would cost in real SOL. **Devnet SOL has no cash value.**

## Cost to score one clip

| | Price | December 2026 | From January 2027 |
|---|---|---|---|
| [Gemini 3.8 Flash](https://aistudio.google.com/docs/pricing) | $0.75 in, $3.75 out per million tokens. Doubles on 1 January 2027 | $0.012 | $0.025 |
| [TwelveLabs Pegasus 1.6](https://www.twelvelabs.io/pricing) | $1.75 per hour of video, $7.50 per million output tokens | $0.018 | $0.018 |
| **Total** | | **about $0.03** | **about $0.04** |

## Solana cost per payout

| | Lamports | SOL | At $55.85 |
|---|---|---|---|
| Treasury mode: network fee | 5,000 | 0.000005 | $0.0003 |
| Program mode: fee plus rent for the claim account | 483,950 | 0.000484 | $0.027 |

The fee is 5,000 lamports for one signature. The program's claim account is 58 bytes, and its rent deposit is 478,950 lamports. It is never returned, because the account is what stops a second payment. Both figures came from Solana's devnet RPC (`getFeeForMessage` and `getMinimumBalanceForRentExemption`). Solana has been [lowering rent in steps](https://solana.com/upgrades/reduced-rent), so check again before relying on them.

Neither mode adds a priority fee.

## Monthly running cost

At January 2027 prices, with clips kept for 30 days. It assumes a 40 MB upload and about 16 MB sent to the AI providers per clip.

| Clips a month | AI | [Render](https://render.com/pricing) server | Render [bandwidth](https://render.com/docs/outbound-bandwidth) | [R2 storage](https://developers.cloudflare.com/r2/pricing/) | Total |
|---|---|---|---|---|---|
| 100 | $4.22 | $7 | $0 | $0 | **about $11** |
| 1,000 | $42.18 | $7 | $1.59 | $0.55 | **about $51** |
| 10,000 | $421.83 | $7 | $22.65 | $7.21 | **about $459** |

This uses the free plans of [Neon](https://neon.com/pricing) and [Vercel](https://vercel.com/docs/plans/hobby), 5 GB of free Render bandwidth and 10 GB of free R2 storage. The $7 server has not been load-tested, so 10,000 clips may need a larger one. The default limit is 150 clips a day, about 4,500 a month.

## What a bounty pool would cost

We do not know how many clips would earn a bounty, so here are two made-up cases:

- **Low:** 10% of clips are paid, with an average score of 7.0 (0.049 SOL each)
- **High:** 25% of clips are paid, with an average score of 7.5 (0.05625 SOL each)

| Clips a month | Low | High |
|---|---|---|
| 100 | 0.49 SOL ($27) | 1.41 SOL ($79) |
| 1,000 | 4.9 SOL ($274) | 14.1 SOL ($785) |
| 10,000 | 49 SOL ($2,736) | 141 SOL ($7,853) |

The default daily cap of 1 SOL limits payouts to about 30 SOL a month, so both 10,000-clip cases would need a higher cap.

**What this shows:** scoring is cheap and bounties are not. At 1,000 clips a month, the low case pays out about five times what it costs to run the service.

## Who could fund bounties

These are **ideas, not plans**. Nobody has agreed to any of them, and none of this is built.

- **Sponsored categories.** A nature group or weather project funds bounties for the footage it wants. It would need proof that clips are genuine and clear rights to use them.
- **Clip licensing.** A newsroom or researcher pays to use a clip, and the price is split with the person who filmed it. It would need a licence agreement and checks on who filmed what.
- **Research datasets.** A lab pays for a set of labelled, consented clips. Today's consent text does not cover this.
- **A fee per bounty.** The pool's funder pays a small percentage to cover scoring. At $0.04 a clip, this could be low.
- **Grants.** These can pay for building and testing, but not for bounties that never end.

Each one depends on trusted scores and on knowing who filmed a clip. The first is not proven yet, and the second is not solved. Paying real money would also need a security audit and legal advice.
