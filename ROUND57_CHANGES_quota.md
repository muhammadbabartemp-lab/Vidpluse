# ROUND 57 — Quota-aware multi-account switching (copied from Antigravity-Manager)

Owner: lead. No commits. The dev app that the user is running was **not** killed;
every check below ran in an isolated profile or in a plain Node process.

## What the user asked for

1. Copy the **whole logic** of `https://github.com/lbjlaq/Antigravity-Manager`
   for account / model quota.
2. Show **per-account, per-model remaining quota** in Connect Accounts.
3. **Automatically switch to the next account** when a model's quota is
   exhausted.
4. A clear **"no other account available"** message when nothing is left.
5. Test it.
6. (Carried over) The Autopilot Control Room must stay a two-tab Niche-Copier
   clone, screenshot-verified at 375 / 768 / 1440.

## What was ported from the Rust app (not vendored)

The original is a Tauri/Rust proxy with its own scheduler. Re-implementing the
scheduler would mean replacing CLIProxyAPI, which already runs here on
`127.0.0.1:8317`. So the *logic* was ported into the existing engine, and the
local proxy stays the transport:

| Antigravity-Manager (Rust) | VidPulse (JS) |
| --- | --- |
| `modules/quota.rs` `QUOTA_API_ENDPOINTS` (sandbox → daily → prod) | `src/engine/antigravityQuota.js` `MODEL_ENDPOINTS` |
| `retrieveUserQuotaSummary` weekly + 5h buckets, fused into the model rows because `fetchAvailableModels` always reports 100 % | `fetchQuotaSummary()` + `fuseGroups()` (5h bucket preferred, weekly fallback) |
| 403 with a project id retried once without it, then `is_forbidden` | same retry, `forbidden: true` |
| `loadCodeAssist` tier chain (`paidTier` → `currentTier` → default `allowedTier`) and `normalize_subscription_tier` | `fetchTier()` + `normalizeTier()` |
| `tier_priority` ULTRA 0 / PRO·ENTERPRISE 1 / FREE 2 | `tierPriority()` |
| smart account recommendation (highest remaining wins) | `pickAccount()` / `feasibleAccounts()` |
| 403 accounts marked and skipped; 429/401 silent rotation | `prepareQuotaRouting()` pauses exhausted credentials in CLIProxyAPI and picks the next one |
| "no available account" verdict | `describeQuotaBlock()` → `AG_NO_ACCOUNT` |

## Files

- **NEW** `src/engine/antigravityQuota.js` — dependency-free quota reader:
  credentials from `~/.cli-proxy-api/antigravity-*.json`, the three model
  endpoints, the summary endpoint, tier lookup, 2-minute cache persisted to
  `~/.vidpulse-studio/antigravity_quota_cache.json`.
- `src/engine/antigravityManager.js` — new `getQuotaOverview()`,
  `describeQuotaBlock()`, `prepareQuotaRouting()`, `resumeExpiredQuotaPauses()`;
  `formatReset()` / `quotaPauseUntil()` helpers; settings gained
  `activeAccountEmail`, `quotaAutoSwitch`, `quotaPauses`; `chatCompletion()` now
  routes before the model cascade and turns a quota failure into `AG_NO_ACCOUNT`.
- `main.js` — IPC `antigravity-quota` and `antigravity-quota-route`.
- `preload.js` — `antigravityQuota` / `antigravityQuotaRoute` bridges.
- `src/app/assets/js/antigravity.js` — `loadQuota()`, `paintQuota()`,
  `quotaCardHtml()` + the strip, Auto-switch toggle, Refresh quota, banner; the
  Antigravity card is now full width (`.sa-card-accounts`).
- `src/app/assets/css/settings-accounts.css` — `.ag-quota*` block, 900/720/460 px
  responsive rules (all scoped to `#view-settings, #view-antigravity`).
- **NEW** `scripts/test-round57-quota.js` — 26 checks.
- **NEW** `scripts/e2e/quota-probe.js` — Electron screenshot probe.
- **NEW** `scripts/e2e/quota-route-live.js` — real proxy/Google switch test.

## Behaviour

**Quota read.** `openAccordion`-free: Connect Accounts paints instantly from the
on-disk snapshot, then refreshes. Each account shows the tier chip (`FREE` here),
average remaining, `N/M models usable`, the four highest models with a bar, %
and reset window, and the rest behind "N more models". The strip above reports
`2 accounts · 100% average left · checked 2s ago · best Gemini 3 Flash 100%`.

**Switch.** Before every AI call `prepareQuotaRouting(model)`:
1. resumes any pause whose reset has passed;
2. reads the (cached) quota matrix;
3. if one account has ≤ 2 % for that model, it is **disabled in CLIProxyAPI**
   (`PATCH /v0/management/auth-files/status`) with a pause record capped at the
   reset time (max 6 h) — the proxy round-robins only over enabled credentials,
   so the next request physically lands on the healthy account;
4. `activeAccountEmail` is persisted and the console logs
   `Quota switch: a@x → b@x (100% left for gemini-3-flash)`.

**No account left.** When every account is at 0 % the router returns
`AG_NO_ACCOUNT` before any request is made and the UI shows the red banner:

> No other Antigravity account has quota left for gemini-3-flash — all 2
> connected accounts are used up. Quota resets in 7d 0h. Add another Google
> account in Connect Accounts, or wait for the reset.

A single connected account gets the singular wording
(`No other Antigravity account is available — the only connected account …`).

**Never blocks on a quota outage.** A network/401 error in the quota service is
reported per account (`Unreadable`) and routing is skipped, so generation
behaves exactly as before.

## Verification

| Check | Result |
| --- | --- |
| `node scripts/test-round57-quota.js` | **26/26** |
| `node scripts/test-round56-control-room.js` | 26/26 (no regression) |
| `node scripts/test-round55-control-room.js` | **113 / 0** |
| `node scripts/e2e/quota-route-live.js` | **ALL LIVE CHECKS PASSED** (real Google quota, real proxy pause, auto-restore) |
| `electron scripts/e2e/quota-probe.js` | **0 problems**, 8 PNGs at 1440 / 768 / 375 |
| `electron scripts/e2e/ui-probe.js` | **0 problems**, two tabs, 14 phases, 15 PNGs |

Live routing log (`.tmp` output, reproduced in `ROUTE_LIVE`):

```
real quota: a@x=100%/FREE | b@x=100%/FREE
switch routing: {"ok":true,"to":"b@x","percent":100,"switched":true,"paused":["a@x"]}
proxy after switch: [{a@x,disabled:true},{b@x,disabled:false}]
blocked routing: AG_NO_ACCOUNT + "No other Antigravity account has quota left…"
restored credentials: both disabled:false, pauses {}
```

## Evidence

- `screenshots/after/round57-quota/01-quota-1440.png` … `07-quota-restored-1440.png`
  (`04b-quota-rows-375.png` is the mobile model-row crop).
- `screenshots/after/round57-quota/probe.json` — live IPC payload + DOM assertions.
- `screenshots/after/round57-quota/route-live.json` — real switch + restore log.
- `screenshots/after/round56c-probe/*` — the two-tab Control Room, re-shot after
  the quota work to prove nothing regressed.

## Known limits

- CLIProxyAPI has no "route to this credential" API, so switching is done the way
  the original app does it: an exhausted credential is **temporarily disabled**
  and re-enabled automatically at its reset. While paused it is also invisible to
  the CapCut helper that shares this proxy — acceptable at a 6 h cap, and the
  index file is unchanged.
- Upstream still answers `503 MODEL_CAPACITY_EXHAUSTED` for `gemini-3-flash`
  intermittently. That is provider capacity, **not** quota, so it never triggers
  a switch; the quota banner stays green and the old `AG_CAPACITY` message is
  unchanged.
- Quota is only re-read every 2 minutes (or on Refresh) — Google's numbers move
  slowly, and each read is two HTTPS calls per account.
