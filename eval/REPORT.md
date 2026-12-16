# Scoring evaluation

Generated 2026-12-16 by `node eval/report.js`. Scoring version 2.0, models gemini-3.5-flash-lite, pegasus1.6, gemini-3.1-flash-lite.

## Read this first

- The scoring code or models changed after these results were made.

## Targets

| Target | Result | Verdict |
| --- | --- | --- |
| Rank correlation with human labels is at least 0.7 | 0.56 | FAIL |
| The same clip scored again differs by at most 0.5 | 0.7 (largest difference, 10 clips) | FAIL |
| At most 2 common clips are paid | 6 | FAIL |
| All 10 altered clips are caught in every version | 10 of 10 | PASS |

## Old and new scoring

The labels were made by one person who did not see any score. The old column is a **reconstruction** of the hackathon formula: Gemini rarity x 0.7 + 1.5, because the TwelveLabs half always fell back to 0.5. The new prompt returns a class and not a number, so the middle of that class's score band stands in for the old Gemini number. It was not produced by running the old code.

|  | New | Old (reconstructed) |
| --- | --- | --- |
| Clips compared | 58 | 60 |
| Spearman rank correlation | 0.56 | 0.613 |
| 95% interval | 0.338 to 0.727 | 0.417 to 0.778 |
| Same class as the label | 43% | 35% |
| Within one class | 74% | 65% |
| Correlation on the same 58 clips | 0.56 | 0.61 |

Clips sent to review have no final score, so they are not in the new column.

## Clips that match an example in the prompt

The scoring prompt lists example events for each class, such as "a tornado clearly touching the surface". 45 of the 60 clips closely match one of those examples, so the models were nearly told the answer. The other 15 are the fairer test. The marks are in the in_prompt_examples column of the manifest.

| New scoring | Clips compared | Correlation | 95% interval | Same class | Within one class |
| --- | --- | --- | --- | --- | --- |
| All clips | 58 | 0.56 | 0.338 to 0.727 | 43% | 74% |
| Matches a prompt example | 43 | 0.582 | 0.332 to 0.765 | 40% | 72% |
| No match | 15 | 0.372 | -0.185 to 0.827 | 53% | 80% |

With this few unmatched clips the correlation can move a lot by chance, so read it together with its interval.

## Who gets paid

| Rule | Common clips paid | Rare or better clips not paid |
| --- | --- | --- |
| New scoring, minimum 6.0 | 6 of 23 | 6 of 31 |
| Old scoring as it was (it had no minimum) | 23 of 23 | 0 of 31 |
| Old scoring with today's minimum of 6.0 | 2 of 23 | 13 of 31 |

Common clips paid by the new scoring: c06, c15, c34, c44, c48, c54. Rare or better clips not paid: c09, c18, c24, c31, c52, c55. Of those, waiting for a person to review: c24.

## Outcomes

Of 60 clips, 58 got a score, 2 went to review (3%) and 0 could not be scored. Clips where a model gave no answer: none.

## Repeat runs

10 clips were scored up to 3 times. For the 10 with at least two scores, the largest difference was 0.7 and the average 0.22. Over the target: c08 (0.6), c09 (0.7). Outcome changed between runs: none. Payment changed between runs: none.

## Duplicates

10 of 10 clips were caught in every altered version (60 of 60 copies). A copy is caught when its similarity is at least 0.85.

| Change | Caught | Lowest similarity |
| --- | --- | --- |
| lower bitrate | 10 of 10 | 0.979 |
| rescaled to 360 lines | 10 of 10 | 0.970 |
| cropped 5 percent | 10 of 10 | 0.888 |
| first second trimmed | 10 of 10 | 0.984 |
| letterboxed | 10 of 10 | 0.966 |
| brighter | 10 of 10 | 0.954 |

False matches between different clips: 0 in 1770 pairs of 60 clips. The closest different pair reached 0.839. Altered copies that also matched some other clip: 0.

Not tested: mirrored, rotated, re-filmed or sped-up copies, and several changes at once.

## By category

| Category | Clips | Scored or reviewed | Sent to review | Average score | Correlation | Same class | Within one |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Sports | 10 | 10 | 0 | 3.5 | 0.82 | 80% | 100% |
| Other | 10 | 10 | 0 | 5.1 | 0.792 | 60% | 70% |
| Astronomical | 10 | 10 | 0 | 5.9 | 0.488 | 20% | 50% |
| Wildlife | 10 | 10 | 0 | 5.2 | 0.411 | 20% | 70% |
| Natural Event | 10 | 10 | 0 | 5.8 | 0.297 | 20% | 70% |
| Weather | 10 | 10 | 2 | 3.4 | 0.65 | 63% | 88% |

About 10 clips per category is too few to compare categories with confidence.

## Worst misses

**c52, Astronomical: Sunset in Yogyakarta.** The person said extreme. The system gave 0.8 (common), 3 classes too low. gemini saw "Sunset" and chose common; twelvelabs saw "Sunset sky view" and chose common.

**c31, Astronomical: International Space Station passing the Moon and Jupiter.** The person said extreme. The system gave 0.9 (common), 3 classes too low. gemini saw "Moon and stars in night sky" and chose common; twelvelabs saw "Moon and planet conjunction" and chose common.

**c55, Weather: Downburst Piracicaba 2025.** The person said extreme. The system gave 2.7 (common), 3 classes too low. gemini saw "strong wind storm" and chose uncommon; twelvelabs saw "Heavy Fog" and chose common.

**c16, Astronomical: Lunar eclipse 2018 in Slovenia.** The person said once in a lifetime. The system gave 6.5 (uncommon), 3 classes too low. gemini saw "lunar eclipse" and chose uncommon; twelvelabs saw "Total Lunar Eclipse" and chose uncommon.

**c30, Natural Event: Grand geyser erupting 20190714 093149 VID.** The person said once in a lifetime. The system gave 6.5 (uncommon), 3 classes too low. gemini saw "geyser eruption" and chose uncommon; twelvelabs saw "Geyser Eruption" and chose uncommon.

## Every clip

| Clip | Category | Title | Label | Outcome | New | Old | Gemini | TwelveLabs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| c01 | Sports | Skateboarding-Street-World-Championship-Tokyo-Japan-2023-12-17 04183-04229 | common | scored | 2.9 | 3.2 | common | uncommon |
| c02 | Other | Typing example | common | scored | 0.9 | 3.2 | common | common |
| c03 | Sports | Aythorpe Roding CC v Terling CC, Essex, England Video 1 batsman clean bowled out | common | scored | 0.9 | 3.2 | common | common |
| c04 | Astronomical | Meteor over Chelyabinsk, 15 February 2013 (dashcam) | extreme | scored | 9.9 | 8.3 | once in a lifetime | once in a lifetime |
| c05 | Astronomical | End of total phase of the solar eclipse in Zaragoza 20260812 203023 | once in a lifetime | scored | 8 | 6.9 | rare | rare |
| c06 | Wildlife | Video of a Coyote Hunting, Catching, and Eating a Vole | common | scored | 6.3 | 5.7 | uncommon | uncommon |
| c07 | Wildlife | First underwater video of True's beaked whales underwater | rare | scored | 6.3 | 5.7 | uncommon | uncommon |
| c08 | Other | Domino collapse at PAX 2009 | extreme | scored | 6.3 | 5.7 | uncommon | uncommon |
| c09 | Natural Event | Waves crashing on rocks off Beach 4, Kalaloch Beach, Washington 02 | rare | scored | 0.7 | 3.2 | common | common |
| c10 | Other | Falcon 9 Flight 99 first stage landing (KSC-20201121-MH-MAT01-0001) | extreme | scored | 8 | 6.9 | rare | rare |
| c11 | Weather | Large hail 28 July 2021 Galley Common UK | common | scored | 0.9 | 3.2 | common | common |
| c12 | Wildlife | Squirrel eating pumpkin seeds | common | scored | 0.9 | 3.2 | common | common |
| c13 | Weather | Snow falling in Charlton MA 2025-12-14 | common | scored | 1.3 | 3.2 | common | common |
| c14 | Sports | Goldenberg bench press world record 156kg 2020 | common | scored | 0.9 | 3.2 | common | common |
| c15 | Wildlife | Snow leopard family, Spiti, Himachal Pradesh, India | common | scored | 8.4 | 7.8 | extreme | rare |
| c16 | Astronomical | Lunar eclipse 2018 in Slovenia | once in a lifetime | scored | 6.5 | 5.7 | uncommon | uncommon |
| c17 | Wildlife | Brown bear fishing for salmon -- Crescent Lake, Alaska - August 2015 | extreme | scored | 6.9 | 6.9 | rare | uncommon |
| c18 | Astronomical | Sunset under the Golden Gate Bridge, February 10 2025 | rare | scored | 0.8 | 3.2 | common | common |
| c19 | Wildlife | Deer feeds in the backyard | uncommon | scored | 0.9 | 3.2 | common | common |
| c20 | Other | The washing machine that is being operated | common | scored | 0.9 | 3.2 | common | common |
| c21 | Sports | Base jump | uncommon | scored | 7.9 | 6.9 | rare | rare |
| c22 | Sports | GHD Gorjanci 2012 YUGO crash Janko Kožman | uncommon | scored | 6.3 | 5.7 | uncommon | uncommon |
| c23 | Other | Town Street Bridge span collapse | rare | scored | 8 | 6.9 | rare | rare |
| c24 | Weather | Fort Pierce Warehouse Camera | once in a lifetime | needs review |  | 7.8 | extreme | uncommon |
| c25 | Astronomical | Dart impact replay | extreme | scored | 9.4 | 7.8 | extreme | once in a lifetime |
| c26 | Other | Disney Wish quick service food review trying all the different items available | common | scored | 0.8 | 3.2 | common | common |
| c27 | Natural Event | Poas Volcano Eruption 2025 04 23 | extreme | scored | 8 | 6.9 | rare | rare |
| c28 | Other | Tacoma Narrows Bridge destruction | extreme | scored | 9.4 | 7.8 | extreme | once in a lifetime |
| c29 | Sports | 2018 Davis Cup Americas Zone - Uruguay vs Mexico - 07 | common | scored | 0.9 | 3.2 | common | common |
| c30 | Natural Event | Grand geyser erupting 20190714 093149 VID | once in a lifetime | scored | 6.5 | 5.7 | uncommon | uncommon |
| c31 | Astronomical | International Space Station passing the Moon and Jupiter | extreme | scored | 0.9 | 3.2 | common | common |
| c32 | Natural Event | 007 Volcano eruption of Litli-Hrútur in Iceland in 2023 Video by Giles Laurent | extreme | scored | 8 | 6.9 | rare | rare |
| c33 | Natural Event | Strokkur geyser eruption in Iceland | rare | scored | 6.4 | 5.7 | uncommon | uncommon |
| c34 | Astronomical | Partial solar eclipse viewed through a telescope | common | scored | 6.3 | 5.7 | uncommon | uncommon |
| c35 | Sports | Wingsuiters Vs Rope Walkers at Chamonix | uncommon | scored | 6.8 | 5.7 | uncommon | rare |
| c36 | Other | Desert Duck 744 Accident | once in a lifetime | scored | 8 | 6.9 | rare | rare |
| c37 | Natural Event | FBI tsunami video - Pago Pago parking lot | extreme | scored | 9.9 | 8.3 | once in a lifetime | once in a lifetime |
| c38 | Weather | Rain falling on road - gnangarra | common | scored | 0.8 | 3.2 | common | common |
| c39 | Wildlife | Sea Snake eating Moray Eel, Fiji (Laticauda colubrina vs. Gymnothorax sp.) | once in a lifetime | scored | 6.8 | 6.9 | rare | uncommon |
| c40 | Natural Event | Running Stream Of Water | common | scored | 1.4 | 3.2 | common | common |
| c41 | Sports | 2018 Columbus Marathon runners | common | scored | 1.1 | 3.2 | common | common |
| c42 | Weather | Lightning Storm in Rolla | rare | scored | 6.5 | 5.7 | uncommon | uncommon |
| c43 | Sports | Unicycle trials | rare | scored | 6.3 | 5.7 | uncommon | uncommon |
| c44 | Wildlife | Female leopard (Panthera pardus) with two cubs | common | scored | 6.1 | 5.7 | uncommon | uncommon |
| c45 | Other | Radio Network House implosion | once in a lifetime | scored | 8 | 6.9 | rare | rare |
| c46 | Weather | Morning Fog on Lake BRoll 10s | common | scored | 0.9 | 3.2 | common | common |
| c47 | Sports | Ski jumping at the 2020 Winter Youth Olympics - 19 January 2020 - 07 | common | scored | 1.1 | 3.2 | common | common |
| c48 | Natural Event | 040 Eqi glacier calving filmed in slow motion (Greenland) Video by Giles Laurent | common | scored | 8.4 | 7.8 | extreme | rare |
| c49 | Natural Event | Kaneyamanotaki Waterfall Movie.webm | uncommon | scored | 0.9 | 3.2 | common | common |
| c50 | Wildlife | Siamese Maine Coon 3 2019-06-10 | common | scored | 1.2 | 3.2 | common | common |
| c51 | Wildlife | Iran - Pseudocerastes urarachnoides 2015 | extreme | scored | 8 | 6.9 | rare | rare |
| c52 | Astronomical | Sunset in Yogyakarta | extreme | scored | 0.8 | 3.2 | common | common |
| c53 | Other | Traffic on Slovenska street 2 | common | scored | 0.8 | 3.2 | common | common |
| c54 | Weather | Rainbow - Tokyo - Arakawa river - July 11 2021 | common | scored | 6.4 | 5.7 | uncommon | uncommon |
| c55 | Weather | Downburst Piracicaba 2025 | extreme | scored | 2.7 | 5.7 | uncommon | common |
| c56 | Natural Event | Avalanche on the Pobeda peak | rare | scored | 8 | 6.9 | rare | rare |
| c57 | Astronomical | Northern lights near Vancouver | rare | scored | 6.5 | 5.7 | uncommon | uncommon |
| c58 | Weather | 2026 Akçamezra IF3 tornado near Çangallı | uncommon | needs review |  | 6.9 | rare | uncommon |
| c59 | Weather | Park Fire, Fire Tornado - Butte County, CA | rare | scored | 8 | 6.9 | rare | rare |
| c60 | Astronomical | Apollo 11 moonwalk montage | once in a lifetime | scored | 9.9 | 8.3 | once in a lifetime | once in a lifetime |

## Limits of this test

- One person made the labels. Another person could disagree.
- The clips are public. The models may have seen some of them in training, which could make famous events easier.
- Most clips match an example in the scoring prompt. See the section on that above.
- The clips were chosen to cover a range of rarity. Real uploads will contain far more common clips.
- "Rare" is a judgement about how often an event is filmed, not a measured frequency.
