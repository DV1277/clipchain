# How scoring works

Scoring version 2.0. The code is in `backend/src/scoring/`.

**The score is an opinion.** Two AI models estimate how often an event like this gets filmed. Nobody has measured real frequencies, and the examples below were chosen by hand.

## 1. Preparing the clip

Both models get the same small MP4 copy with no metadata: H.264, at most 720 lines on the short side, 30 frames a second and 60 seconds. The website makes it in the browser before uploading, at about 1.2 Mbps, and the server checks it and removes metadata again. When a browser cannot, the server makes it with ffmpeg at up to 1.5 Mbps, which is how every clip in the test below was made. They never see the uploader's title, location, category or filename.

## 2. Two separate answers

The defaults are `gemini-3.5-flash-lite` and TwelveLabs `pegasus1.6`. If the first Gemini model fails or is overloaded, `gemini-3.1-flash-lite` is asked instead. The two can judge a clip differently, so the receipt names the model that answered.

Gemini and TwelveLabs get the same question, and neither sees the other's answer. Each returns:

- what it can see or hear that supports its answer (its evidence)
- the event and its category
- a frequency class
- how confident it is, from 0 to 100%
- whether the clip looks like original footage, a screen recording, or edited or synthetic video

| Class | Score range | Meaning |
|---|---|---|
| Common | 0 to 4.9 | Most people could film this any day by going to the right place |
| Uncommon | 5.0 to 6.9 | Happens regularly, but takes some luck, timing or travel |
| Rare | 7.0 to 8.4 | Few people ever film this |
| Extreme | 8.5 to 9.4 | Only a handful of good recordings appear worldwide in a typical year |
| Once in a lifetime | 9.5 to 10 | Recorded only a few times ever, or once in decades |

The question includes an example of each class for all six categories: natural event, weather, wildlife, astronomical, sports and other. They are in `baselines.js`.

**The category does not change the score.** It only selects which examples the receipt shows. Choosing a different category cannot raise a payout.

An answer with missing or invalid fields is thrown away. It is never replaced with a default.

## 3. Do they agree?

| Answers | Result |
|---|---|
| Same class | Scored |
| One class apart | Scored, weighted towards the lower class |
| Two or more classes apart | Held for review |
| Only Gemini or only TwelveLabs answered, after retries and the Gemini fallback | Held for review |
| Either model doubts the clip is original footage | Held for review |
| Neither model answered | No score |

Held clips are never paid automatically. Demo clips are not reviewed, so a held demo clip stays without a score. A person can approve a clip with a score, or reject it. The receipt then says that a person decided.

If a clip was held only because Gemini or TwelveLabs was unavailable, the same file can be submitted again.

## 4. The maths

Each class has a fixed range. A clip starts in the middle and moves:

- up or down by the difference between its confidence and 75%
- up by 10 points with three or more pieces of evidence, down by 10 with fewer than two

The position is kept between 10% and 90% of the range and rounded down. For common clips the direction is reversed, because being surer that something is ordinary should lower the score.

**Same class.** The two confidence values are averaged, and the shorter evidence list counts.

> Both models say rare, 90% and 80% sure, with 4 and 3 pieces of evidence.
> 50 + 10 (85% compared with 75%) + 10 (evidence) = 70.
> 70% of the way from 7.0 to 8.4 is **7.9**.

**One class apart.** Each answer is scored on its own, and the lower one counts twice.

> One model gets 5.8 (uncommon), the other 7.9 (rare).
> (2 × 5.8 + 7.9) / 3 = **6.5**

The same answers always give the same score. The models may not give the same answers twice.

## 5. From score to bounty

```
lamports = floor(scoreX10² × 1,000,000 / 100)     scoreX10 = score × 10
```

| Score | Bounty (devnet SOL) |
|---|---|
| Below 6.0 | 0 |
| 6.0 | 0.036 |
| 7.0 | 0.049 |
| 8.0 | 0.064 |
| 9.0 | 0.081 |
| 10.0 | 0.1 (also the maximum) |

These are the default settings. The calculated scores stop at 9.9. A reviewer can set 10.0.

## Duplicates

A clip is compared with earlier ones in two ways. SHA-256 catches the same file. For edited copies, the server takes four frames a second, turns each into a 64-bit fingerprint and compares the sequences. A match of 85% or more counts as a duplicate. [ARCHITECTURE.md](ARCHITECTURE.md#duplicate-rules) lists which earlier clips count.

## Results

Measured on 16 December 2026 with scoring 2.0. **Three of the four targets were missed.** Treat scores as an opinion, not a measurement.

| Measure | Target | Result | |
|---|---|---|---|
| Rank correlation with a person's labels | at least 0.7 | 0.56 (95% interval 0.34 to 0.73) | Missed |
| Largest change when the same clip is scored 3 times | at most 0.5 | 0.7, on 10 clips. The average was 0.22 | Missed |
| Common clips that would be paid | at most 2 | 6 of 23 | Missed |
| Clips whose re-encoded copies are all caught | 10 of 10 | 10 of 10 | Met |

The test used 60 openly licensed clips, 10 per category. One person labelled each clip before seeing any score.

What we learned:

- **The models and the person often disagree by one class.** 43% of clips got the same class, 74% were within one.
- **When they disagreed, the models were usually lower:** 24 clips lower, 9 higher. A sunset, the space station passing the Moon and a downburst were each scored three classes lower.
- **Some clips the person called common were paid**, such as snow leopards and a calving glacier, which both models called rare or higher.
- **The new scoring does not rank clips better than the old formula.** A reconstruction of the hackathon formula reached 0.61 on the same 58 clips. The gap is well within the margin of error. What the new scoring adds is the reasons, the review step and a refusal to pay when a model fails.
- **The minimum score matters more than the formula.** The hackathon version had no minimum, so it would have paid all 23 common clips.

The scoring and the labels were not changed after seeing these results. One thing was: the duplicate limit went from 0.80 to 0.85, because 0.80 wrongly matched 9 of 1,770 pairs of different clips. At 0.85 none matched, and 401 of 420 altered copies were still caught. The report's note that the scoring code changed refers to this.

Limits of this test:

- The labels are one person's view. A second, independent person is needed to know how much two people agree.
- 45 of the 60 clips show an event that the scoring prompt gives as an example. On the other 15, the correlation was 0.37, with too few clips to say more.
- Famous clips may have been in the models' training data.
- 10 clips per category is too few to compare categories.

Every clip, label and answer is in [eval/REPORT.md](../eval/REPORT.md). Sources and licences are in [eval/manifest.csv](../eval/manifest.csv).

## Compared with the hackathon version

The first version added Gemini's own 0 to 10 number (70%) to TwelveLabs' confidence (30%). The two TwelveLabs endpoints it used later shut down. The code hid the error and used a default, which added 1.5 to every score. If Gemini could not read a video, it could also be asked to guess from the filename. Both behaviours are gone.
