# Antigravity model catalog — live audit 2026-11-30

Source: `scripts/audit-antigravity-models-r50.js`
Evidence: `screenshots/after/antigravity-model-audit-r50/evidence.json`

The cumulative catalog contains **15** observed request IDs. Each ID was probed
directly against `/v1/chat/completions` on both saved Antigravity accounts with
app-side failover disabled. The live `/v1/models` snapshot fluctuated between
audits (12–15 IDs), so the audit is cumulative: `currentAdvertisedModels` records
the latest raw snapshot, while `advertisedModels` keeps every observed ID.

A model is **working** if any account answered `OK` in any audit. It is removed
as **unavailable** only when no account has ever produced a successful reply.
Transient 429/503 capacity failures are recorded as flaky, not as removal.

## Working models added to the app (10)

| Model ID | Result | Notes |
|---|---|---|
| `gemini-3-flash` | working | Per-account capacity can be flaky; router retries/fails over. |
| `gemini-3.1-flash-image` | working | Replies `OK` on both accounts. |
| `gemini-3.1-flash-lite` | working | Capacity-failed on one account, answered on the other. |
| `gemini-3.8-flash-high` | working | Proxy answers with alias `gemini-3.8-flash-n`. |
| `gemini-3.5-flash-lite` | working | Capacity-failed on one account, answered on the other. |
| `claude-opus-4-6-thinking` | working | Replies `OK` on both accounts. |
| `claude-sonnet-4-6` | working | Replies `OK` on both accounts. |
| `gemini-3.8-flash-tiered` | working | Replies `OK` on both accounts. |
| `gemini-4-hydrogen-xhigh` | working | Proxy answers with alias `gemini-4-hydrogen`. |
| `gpt-oss-120b-medium` | working | Capacity-failed on one account, answered on the other. |

## Unavailable models removed from the app (5)

| Model ID | Failure on both accounts |
|---|---|
| `claude-sonnet-5-5-high` | HTTP 404 — `Requested entity was not found.` |
| `claude-opus-5-5-high` | HTTP 404 — `Requested entity was not found.` |
| `gemini-4-argon-high` | HTTP 404 — `Requested entity was not found.` |
| `gemini-4-carbon-high` | HTTP 404 — `Requested entity was not found.` |
| `gemini-4-neon-xhigh` | HTTP 404 — `Requested entity was not found.` |

## Where the working-only list is enforced

- Engine router: `src/engine/antigravityModelCatalog.js`, used by `src/engine/antigravityManager.js`.
- UI dropdown: `src/app/assets/js/antigravity-models.data.js`, loaded before `antigravity.js`.
- The raw `/v1/models` list is still available to the audit script through `fetchAdvertisedModelIds()`, but `fetchModelIds()` returns only working IDs.

## Refresh procedure

Re-run the audit and update both catalog files together:

```bash
node scripts/audit-antigravity-models-r50.js
node scripts/test-antigravity-model-catalog-r50.js
```

Never add an advertised model to the UI or router merely because `/v1/models`
lists it. It must answer `OK` in the audit first.
