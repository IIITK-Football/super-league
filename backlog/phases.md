# Release order

[Open item records](items/) define the assigned work and its acceptance scenarios. Assign an owner in the contributor issue or handoff, review the flow and key screens, and then let contributors build and test approved slices on separate branches from `develop`. A later-phase PR can be prepared in parallel. Merge it only after the shared Worker baseline and its release prerequisites pass, following the existing phase gate for maintainer status. Each release records the next staging walkthrough, outstanding checks and owner actions, and actual staging and production dates separately in [the release record](../docs/release.md).

| Phase | Release or milestone | Items |
| --- | --- | --- |
| 0–2 | Completed foundation, domain slices and API compatibility baseline | Historical records and evidence remain under the original phases. |
| 3 | Worker baseline for active flows | [SL-030](items/SL-030.md), [SL-031](items/SL-031.md), [SL-032](items/SL-032.md). The archive at `/wc` and HLS playback have separate dispositions. |
| 4 | Season setup and published rules | [SL-040](items/SL-040.md), [SL-044](items/SL-044.md). Review division settings, sections, the public season picker and the rules editor before building. |
| 5 | Redesign of the existing pages, media and the home page | [SL-090](items/SL-090.md) design foundations (done), then [SL-098](items/SL-098.md) navigation and loading, [SL-060](items/SL-060.md) home page (placeholder video), [SL-071](items/SL-071.md), [SL-110](items/SL-110.md) backend folded into the Worker, [SL-111](items/SL-111.md) fictional seed divisions, [SL-112](items/SL-112.md) test-mode account switcher, [SL-106](items/SL-106.md) media, [SL-095](items/SL-095.md) player card, [SL-091](items/SL-091.md) division and season, [SL-097](items/SL-097.md) match view and [SL-092](items/SL-092.md) dictator and captain workspaces, then [SL-109](items/SL-109.md) optional division logos. Close-outs: [SL-034](items/SL-034.md), [SL-081](items/SL-081.md), [SL-082](items/SL-082.md), [SL-101](items/SL-101.md). |
| 6 | Registration, teaming and online match operations, built in the new design | [SL-115](items/SL-115.md) addresses of the form `/<division>/<season>/<section>` first, then [SL-045](items/SL-045.md) registration, [SL-113](items/SL-113.md) captain applications and [SL-114](items/SL-114.md) teaming (D-12), [SL-104](items/SL-104.md) the player's own FUT card editor (moved here from phase 7, owner 2026-12-03, because registration and teaming reuse it), alongside [SL-050](items/SL-050.md) and [SL-054](items/SL-054.md). Review applicant, scorer and bracket screens before building. |
| 7 | Lineups, player self-editing and division fantasy | [SL-053](items/SL-053.md), [SL-043](items/SL-043.md). |
| 8 | Match sharing, after brackets and media | [SL-061](items/SL-061.md). |
| 9 | Frontend quality sweep | [SL-099](items/SL-099.md). |
| 10 | Registration and account extensions | [SL-046](items/SL-046.md), [SL-047](items/SL-047.md), [SL-116](items/SL-116.md). Honor item prerequisites within this phase. |
| 10 | Deferred, last priority; blocks no earlier work | [SL-108](items/SL-108.md), [SL-029](items/SL-029.md), [SL-063](items/SL-063.md), [SL-073](items/SL-073.md), [SL-074](items/SL-074.md), [SL-075](items/SL-075.md), [SL-103](items/SL-103.md). |
| 10 | Final sweep | [SL-102](items/SL-102.md), after cutover evidence and retention windows. |

The validator accepts phases 0–10. On 2026-11-30 the owner moved the redesign of existing pages ahead of the new features, which are then built in that design. Milestones in phases 8 and 10 use explicit item dependencies within the phase. A phase closes when its items are done. Work out of sequence can be prepared in separate PRs, but the status commands and protected release checks still govern integration.

An item's approved screens and numbered scenarios are the walkthrough contract. Use the real local and staging app under R10 for people-facing changes. Record the served commit, actor, action, and observed result. A production release that changes media uses a verified production serving path, with owner approval for any hosted cutover.

See [the contributor issue edits](../docs/plans/contributor-issues.md) for the three existing help-wanted assignments.
