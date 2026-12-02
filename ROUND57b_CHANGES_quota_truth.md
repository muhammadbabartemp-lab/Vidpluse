# ROUND 57b — The quota numbers must be true, and the 503/429/404 noise must stop

Owner: lead. No commits. The dev app the user is running was **not** killed; every
check below ran in a separate Electron instance (isolated profile) or a plain Node
process.

## What the user reported

1. "Both accounts, all the models show 100 %. Make sure it is not wrong, and that
   every existing model's data is right."
2. "If any model's quota is finished, show that dropped quota too — that's why I
   shared the GitHub repo."
3. "I know it is giving replies, but why does the CMD window still show that error?
   Tell me and fix it."

## Finding 1 — the 100 % was real, but the presentation was a lie

Raw Google bodies (dumped with `scripts/round57b-dump.js`, both accounts):

```
fetchAvailableModels:  "gemini-3-flash"        quotaInfo {remainingFraction: 0.9998504, resetTime 2026-12-08T10:31:15Z}
                       "gemini-3.1-flash-image" quotaInfo {remainingFraction: 0.9998504, …}   ← identical
                       "gemini-3.5-flash-lite"  quotaInfo {remainingFraction: 0.9998504, …}   ← identical
retrieveUserQuotaSummary:
  Gemini Models        → gemini-weekly  remainingFraction 0.9998504
  Claude and GPT       → 3p-weekly 0.9955315 / 3p-5h 1        (account A)
                       → 3p-weekly 0.9687367 / 3p-5h 1        (account B)
```

So `remainingFraction` is **one weekly bucket per group**, repeated on every model of
that group. 99.985 % left genuinely rounds to 100 %. Two real defects sat on top of
that:

* **The 5h window was preferred.** `pickSummaryBucket()` returned the 5h bucket first,
  and that bucket is back at 1.0 four times a day. Account A's weekly was 96.87 %
  while the 5h was 100 % — the UI would have printed 100 %. Fixed: both windows are
  kept, the **limiting** one is the number (`summarizeGroup()`).
* **Nine rows implied nine budgets.** All Gemini models share one weekly pool, so
  nine identical rows read as fabricated data. Fixed: one row per group, with the
  models listed as chips under it, each carrying its own state.

## Finding 2 — a per-model 429 is invisible to both quota endpoints

The live probe (`scripts/round57b-probe-models.js`, real requests through the proxy):

| model | result |
| --- | --- |
| `gemini-3.8-flash-tiered` | **200** 8.8 s |
| `gemini-3.5-flash-lite` | **200** 1.3 s |
| `gemini-3.1-flash-lite` | **200** 0.9 s |
| `gemini-3-flash` | **200** 1.2 s |
| `gemini-3.1-flash-image` | **429** "You have exhausted your capacity on this model. Your quota will reset after 149h29m25s." |
| `gemini-3.8-flash-high` | **404** "Requested entity was not found." |
| `gemini-4-hydrogen-xhigh` | **503** "No capacity available …" |
| `gemini-2.5-flash` / `-lite` / `-thinking`, `gemini-4-hydrogen-sonar` | **400** "unknown provider for model" (Google lists them, the proxy does not route them) |

The image model really *is* out of quota for ~6.2 days, and neither
`fetchAvailableModels` nor `retrieveUserQuotaSummary` says so — both report 100 %.
That is exactly the discrepancy the user spotted.

**Fix:** the provider's own answer is now recorded, in
`~/.vidpulse-studio/antigravity_model_cooldowns.json`, as a per `email|model` row:

| answer | stored | lifetime |
| --- | --- | --- |
| 429 + "quota will reset after 149h34m54s" | `reason: quota` | until that reset |
| 404 / `NOT_FOUND` | `reason: unsupported` | 24 h |
| 503 `MODEL_CAPACITY_EXHAUSTED` | `reason: capacity` | 90 s |
| any 2xx | entry deleted | — |

`parseResetDuration()` reads `149h34m54s`, `2h30m`, `45m`, `30s`. Cooldowns survive a
restart, expire on their own, and are excluded by `pickAccount()`,
`feasibleAccounts()`, `rankCandidates()` and `getMatrix().usableModels`.

A retry that fails the same way has already round-robined to the other credential, so
`noteModelOutcomeEverywhere()` then records the failure for **every** account — that
is what makes the UI say "both accounts are out for this model" instead of retrying
it forever.

## Finding 3 — the CMD error the user saw was self-inflicted, not Google's

`~/.cli-proxy-api/...` token files are healthy, but
`GET /v0/management/auth-files` reported for **both** credentials:

```
"disabled": false, "unavailable": false,
"status": "error",
"status_message": "{\"error\":{\"code\":404,\"message\":\"Requested entity was not found.\",\"status\":\"NOT_FOUND\"}}"
```

CLIProxyAPI keeps the **last** error per credential. One 404 from probing
`gemini-3.8-flash-high` set that, and then:

1. `classifyCredentialReason()` fell through every regex and returned `AG_AUTH`
   ("This account is unavailable in the local AI engine.");
2. `getUnavailableReason()` treated `/error/i.test(status)` as proof;
3. so `chatCompletion()` threw `AG_AUTH` **before sending a single request** —
   while `gemini-3-flash` and `gemini-3.8-flash-tiered` were answering normally.

That is why the app produced replies and the CMD window still printed errors. Three
changes:

* `classifyCredentialReason()` gained an `AG_MODEL` / `modelLevel` verdict for
  "Requested entity was not found", `NOT_FOUND`, "No capacity available",
  `MODEL_CAPACITY_EXHAUSTED`, "unknown provider for model".
* `getUnavailableReason()` ignores `modelLevel` entries and no longer treats a bare
  `status: error` as unusable; it requires a real credential reason
  (`AG_LOCATION` / `AG_COOLDOWN` / `AG_ONBOARDING` / `AG_AUTH`) or the proxy's
  `unavailable` flag. `getCredentialBlockReason()` skips them too.
* The failover cascade stopped bailing out. It used to `break` after **three**
  transient failures — and the old hardcoded candidate order was
  `gemini-3-flash` → `gemini-3.5-flash-lite` → `gemini-3.1-flash-lite`, so three
  capacity-starved models were enough to end the run before a healthy model was ever
  reached. Now candidates come from `rankCandidates()` (proxy-advertised ∩
  Google-available ∩ not cooling), the strike counter is gone, a ~100 s budget
  bounds the walk, the model that answered is remembered as `lastServedModel`, and
  expected failover lines are `console.log`, not `console.warn`.

## Behaviour now, measured live

`node scripts/round57b-verify-live.js`:

```
CASCADE: request the exhausted image model
  HTTP 429 on gemini-3.1-flash-image; one retry on the next account...
  gemini-3.1-flash-image unavailable (AG_BUSY: 429 …); next candidate.
  Served by gemini-3-flash after 1 other model(s).
  answered by gemini-3-flash in 2842ms: "OK"

CASCADE: request gemini-3-flash
  Skipping models in cooldown: gemini-3.1-flash-image
  answered by gemini-3-flash in 1012ms: "OK"

COOLDOWNS
  babarchannar12252004@gmail.com|gemini-3.1-flash-image  reason=quota  until=2026-12-07T16:11:13Z (149.5h)
  moneymatrix2004@gmail.com|gemini-3.1-flash-image       reason=quota  until=2026-12-07T16:11:13Z (149.5h)
```

No "All model candidates failed", no AG_AUTH, no wasted attempt on `gemini-3.8-flash-high`.

## What the user now sees in Connect Accounts

* One row per **shared quota group** — "Gemini Models", with `Weekly 100% left ·
  resets in 6d 23h · 9 models share it`. The 5h window appears when Google sends one.
* Under it, **one chip per model** with its own state: `ready`, `out of quota ·
  resets in 6d 5h`, `busy · retrying`, `not offered by Google`, `no quota left`.
* Header: `100% left`, tier, `4/9 models ready · 1 cooling down`.
* A model Google lists but the local engine cannot route (four of them — the
  `gemini-2.5-*` family and `gemini-4-hydrogen-sonar` answer "unknown provider for
  model" from the proxy) is dimmed and reads `not routed by the local engine`, so
  "all the model data" is present *and* honest instead of looking available.
* Strip: `2 accounts · 100% average left · checked 2s ago · 2 models out of quota`.
* A note stating that Google groups these models behind one weekly budget, and that a
  model can still run out on its own.
* Because Google reuses display names (five ids all call themselves "Gemini 3.5 Flash
  Lite"), a duplicated name falls back to the model id so nothing looks copy-pasted.

## Files changed

- `src/engine/antigravityQuota.js` — `summarizeGroup()` (limiting window, both
  windows kept), `bucketFraction()` (accepts raw + cached shapes), `exactOf()`,
  cooldown store (`noteModelOutcome`, `noteModelOutcomeEverywhere`,
  `cooldownFor`, `isModelCooling`, `getCooldowns`, `clearCooldowns`,
  `parseResetDuration`), `rankCandidates()`, `summarize()`/`pickAccount()`/
  `feasibleAccounts()`/`resetHint()` aware of cooldowns, group-aware
  `overallPercent`, `COOLDOWN_FILE`.
- `src/engine/antigravityManager.js` — `classifyCredentialReason()` `AG_MODEL`
  verdict, `listManagedCredentials().modelLevel`, `getUnavailableReason()` /
  `getCredentialBlockReason()` no longer poisoned by a model 404,
  `buildModelCandidates()` takes the ranked list + `lastServedModel`,
  `noteServedModel()`, cascade rewritten (no 3-strike break, 100 s budget, quiet
  logs), `getQuotaOverview()` merges cooldowns into each account's models and marks
  each model `routable` against the proxy's live model list,
  `describeQuotaBlock()` has a per-model verdict, settings gained `lastServedModel`.
- `src/app/assets/js/antigravity.js` — `quotaGroups()`, `quotaPct()`,
  `quotaChipState()`, `quotaCardHtml()` rewritten (group rows + model chips +
  shared-budget note), summary line reports cooling models and drops "best … 0 %".
- `src/app/assets/css/settings-accounts.css` — group row separators drawn with
  `::before` (a line can no longer end on a dangling dot), chip styles, the
  shared-budget note fixed (text wrapped in one span; it collapsed into columns at
  375 px), chips become full-width stacked rows on phones so no model name is
  clipped, strip summary wraps instead of truncating.
- `scripts/test-round57b-quota-truth.js` (new, 21 checks),
  `scripts/e2e/quota-probe-57b.js` (new), `scripts/round57b-dump.js`,
  `scripts/round57b-probe-models.js`, `scripts/round57b-verify-live.js` (new).

## Verification

| check | result |
| --- | --- |
| `node scripts/test-round57b-quota-truth.js` | **21/21** |
| `node scripts/test-round57-quota.js` | **26/26** |
| `node scripts/test-round56-control-room.js` | **26/26** |
| `node scripts/test-round55-control-room.js` | **113 / 0** |
| `node scripts/round57b-verify-live.js` (real accounts, real proxy) | answers on the fallback model, both cooldowns 149.5 h, no cascade failure |
| `electron scripts/e2e/quota-probe-57b.js` | **0 problems**, 8 PNGs at 1440 / 768 / 375 |
| `electron scripts/e2e/ui-probe.js` | **0 problems** — tabs `analyze,saved`, 0 legacy tabs, 14 sections, 8 stages (unchanged by this round) |

Screenshots: `screenshots/after/round57b-quota/`
`01-quota-1440`, `02-quota-groups-1440`, `03-quota-768`, `04-quota-375`,
`04b-quota-chips-375`, `05-quota-exhausted-1440`, `06-quota-exhausted-375`,
`07-quota-restored-1440`, with `probe.json` and `live.json`.

Final live state left on this PC: both credentials enabled and `status: active`, no
quota pauses, and the two honest learned cooldowns for `gemini-3.1-flash-image`
(149.5 h) so the UI matches reality on the next launch.

## Defects found by reviewing the screenshots (all fixed)

1. **Five chips all called "Gemini 3.5 Flash Lite".** Google ships the same
   `displayName` on five different ids, so the list read as copy-pasted data. A
   duplicated name now falls back to the model id; the id is always in `title`.
2. **A cooled chip read "out of quota · in 6d 5h"** instead of "resets in 6d 5h" —
   the wrong helper (`quotaResetIn` instead of `quotaResetLabel`).
3. **The shared-budget note collapsed into two columns at 375 px.** `display:flex`
   made the `<b>out of quota</b>` its own flex item; the sentence is now wrapped in a
   single span.
4. **A cooled chip clipped its model name on a phone** ("Gemini 3.1 Flash I…",
   because the state text is long). Chips become stacked full-width rows below 460 px.
5. **A separator dot ended a line.** Separators are now drawn with
   `> span + span::before`, so a break can never leave a dangling "·".
6. **The strip summary truncated at 1440 px** ("… best Gemini 3 Flas…"). It wraps now,
   and the `best <model> <n>%` clause is kept on one line.
7. **Regression I introduced and then fixed:** an empty credential `status_message`
   (a healthy, recovered credential) fell through `classifyCredentialReason()` to
   `AG_AUTH`, so `getUnavailableReason()` blocked every run again. It now returns
   `AG_OK` for an empty message, and a credential reason only counts when the proxy
   actually said something. Caught by `scripts/round57b-verify-live.js`, not by the
   unit tests — which is why the live script exists.

## Known, not fixed here

* The global topbar truncates its page title to "Connect Acc" at 375 px and lets the
  `GPU on` pill sit beside it. It is identical in the ROUND 57 screenshot, i.e.
  pre-existing shell behaviour, and was left alone rather than risk the verified
  layout of every other view.
* Google intermittently answers `503 MODEL_CAPACITY_EXHAUSTED` for a model that is
  otherwise fine. That is provider capacity, not quota: it now produces a 90 s
  cooldown and the run moves on instead of failing.
