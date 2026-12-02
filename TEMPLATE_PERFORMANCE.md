# Template performance measurement plan — ROUND 65

Status: Phase 10 plan. No retention lift has been measured or claimed.

## Purpose

Measure whether the ROUND 65 hook / retention / sound templates improve **first-30-second retention** without degrading average view duration, CTR or upload throughput. All values below are hypotheses to test, not results.

## Unit of analysis

One published video. For each video log:
- `video_id`, `channel_id`, `hook_pack_id`, `retention_device_ids[]`, `sound_design_ids[]`, `sfx_cue_ids[]`
- `template_style`, `template_strength`, `niche`
- `template_ids` full map (source families + additive families)
- `avd_seconds`, `average_percent_viewed`, `retention_30s_percent`, `ctr_percent`, `impressions`
- `variant`/`seed`, `render_duration_seconds`, `render_success` (variation/cooldown audit)

## Experiment design

1. **Baseline**: 20 videos per channel with `retention_templates_enabled:false`, same styles, niches and lengths.
2. **Treatment**: 20 videos per channel with the overlay on. Assign hook packs and sound designs by the engine's seed/channel rotation; log the actual IDs.
3. **Pairing**: match on channel, niche, title length, publish time-of-day and video length bucket (short/medium/long).
4. **Repetition**: at least three channels; do not compare a single video.
5. **Duration**: collect at least 14 days of YouTube Analytics data after each upload so the 30-second and AVD metrics stabilise.

## Primary metric

`retention_30s_percent` (percentage of viewers still watching at 30s). Secondary: `average_percent_viewed`, `avd_seconds`, `ctr_percent`. Guardrails: render success rate must stay at 100% and render duration must not increase by more than 20% versus baseline.

## Analysis

- Report per-hook-pack and per-family mean/median with confidence intervals; treat family-level results as directional until the sample exceeds 30 videos per cell.
- Compare treatment vs baseline with a paired test on `retention_30s_percent`; also check style and scene-kind strata from the scorer dry-run.
- If a family's 30-second retention is below baseline across two channels, disable it for that niche/channel and open a bug for design review.
- Do not aggregate across channels without reporting channel-level effects.

## Data source

YouTube Analytics per video (public metrics available to the owning channel): audience retention curve, average view duration, average percentage viewed, impressions and CTR. Store the export keyed by `video_id` next to the logged template IDs. The app must never fabricate these values; if analytics access is unavailable, mark the experiment "not measured".

## Current status

Not measured. All implementation gates are static/execution QA only.

## Dry-run coverage note

A minimal five-script dry-run selected 25 of the 44 additive bases; this is expected because `pickRetention()` intentionally biases toward scene-kind and style affinity. The formal `scripts/test-retention-scorer-dryrun.js` uses richer scripts whose scenes carry multiple hints and reaches 44/44 bases across 8 scene kinds and 7 styles (`RETENTION_SCORER PASS 22 / FAIL 0`). Coverage is informational, not a claim that every base wins on every script. The top-4 rotation pool is kept because affinity outranks raw breadth; widening to top-6 raised minimal-script coverage only from 25/44 to 27/44.
