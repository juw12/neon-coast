## Run queue
- [x] Afterglow: driving, gates, HUD and personal ghost
- [x] Offline build, driving tests, campaign regression, phone checks
- [ ] Versions, search, GitHub, profile, portfolio, Obsidian & Cairn

## Assumptions
Assumed: improve first-play racing and replayability on the released island. No merge of draft maps. No quantitative comparison to other games.

## Frozen rubric: NC-AG
Gates: deterministic bundle, all routes finishable, retry + pause, ghost reload and best retention, campaign isolation, mobile controls. Self-judged, no independent model.
Anchors 4 / 7 / 10: launch (20%, needs story / menu choice / direct choice with controls); replay (35%, repeat job / distinct timed courses / recorded rival and sector comparison); readability (25%, static marker / visible gate / turns and splits at speed); portability (20%, keyboard / touch / offline and storage resilience).

Round | Change | Gates | Score | Pairwise | Kept | Evidence
---|---|---|---|---|---|---
0 | f8a45b5 | no ghost | 5.75 | — | base | 4/4/7/9: race behind campaign, arrows, offline touch.
1 | Three courses + playback | driving tests pass; visual review flagged low gate visibility | 8.30 | self preference, not blind | yes | 9/9/7/8
2 | Illuminated lines, underglow, course previews, larger touch settings | 6/6 local | 8.95 | self preference, not blind | yes | 9/9/9/8.75

stop: done for local gameplay. Driving tests: 15.90s, 31.42s, 47.28s. 24 smoke checks pass, touch gas/pause/retry tested in Chromium. Four Tilik views of the initial menu passed with zoom and size warnings, not physical devices. Same bytes on rebuild. Search: two existing pages passed. No claim about GTA 6.

stop: distribution blocked. No workflow permission on selected account for native packages. No public release, profile or portfolio change. Release gate reports no Windows/Mac/APK builds or root install metadata on current site. Root install links added locally. Do not merge map drafts as part of this update.
