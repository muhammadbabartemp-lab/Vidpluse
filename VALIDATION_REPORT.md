# Validation report — ROUND 65 retention / sound overlay

Status: implementation and verification complete on 2026-12-02. Retention measurement remains pending.

## Gates run after the overlay edit

| Gate | Result |
|---|---|
| `node scripts/final-gate-syntax.js` | SYNTAX_GATE files=418 fail=0 (ROUND 66 final; 415/0, 416/0 and 417/0 were earlier checkpoints) |
| `node scripts/test-source-template-backend.js` | PASS 9 / FAIL 0 |
| `node scripts/test-motion-wiring.js` | SUMMARY ROUND39 static pass=45 fail=0 |
| `node scripts/test-shot-templates.js` | PASS 34 / FAIL 0 |
| `node scripts/test-round23-wiring.js` | SUMMARY ROUND23 static pass=16 fail=0 |
| `node scripts/test-retention-templates.js` | RETENTION_TEMPLATES PASS 15 / FAIL 0 |
| `node scripts/test-retention-sfx.js` | RETENTION_SFX PASS 9 / FAIL 0 |
| `node scripts/test-retention-scorer-dryrun.js` | RETENTION_SCORER PASS 22 / FAIL 0 |
| `node scripts/qa-retention-render.js` | RETENTION_RENDER PASS 124 / FAIL 0 |
| `env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-retention-ui.js` | `SUMMARY after checks=26 failures=0 files=7`, `VERIFY_PASS retention gallery verified`, `EXIT=0` |
| `node scripts/qa-retention-e2e.js` | E2E_RENDER PASS 11 / FAIL 0 |
| `VP_E2E_OFF=1 node scripts/qa-retention-e2e.js` | E2E_RENDER PASS 11 / FAIL 0 |
| `node scripts/qa-template-overlay-wiring.js` | TEMPLATE_OVERLAY_WIRING PASS 14 / FAIL 0 (ROUND 66) |
| `env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-create-video-ai-e2e.js` | CREATE_VIDEO_AI_E2E PASS 52 / FAIL 0 (ROUND 66 final rerun) |
| `node --check` on all 9 edited JS files | 9/9 OK (earlier checkpoint) |

Key assertions proving non-regression: `catalogue()` still 1,348 templates / 8 categories; overlay is a separate 120-template catalogue; overlay OFF produces exactly 8 template IDs per scene with no retention fields; overlay ON adds 4 families, `retention_direction`, and sound intent; channel seeds produce different mixes for identical hints; cooldown prevents immediate base repeats; SFX cue metadata carries `offset_rule` and `needs-renderer-work`.

## Real-Electron UI QA

Harness `scripts/qa-retention-ui.js` probes the retention gallery at 1440/768/375 on both surfaces, checks 4 tabs / 120 templates / compatibility badges / no horizontal overflow, exercises all four family tabs, verifies Autopilot pick persistence and Create Video pick sync, and requires zero console errors plus unique frame hashes. Run command:

```
env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-retention-ui.js
```

Evidence: `screenshots/after/retention-templates/` and `screenshots/before/retention-templates/`.

Final result: `SUMMARY after checks=26 failures=0 files=7`, `VERIFY_PASS retention gallery verified`, `EXIT=0`. Covered: 120 templates / 4 tabs on both surfaces at 1440/768/375 with zero horizontal overflow, all four family tabs, compatibility badges (24/24 SFX cues flagged `needs-renderer-work`), Autopilot pick persistence through the `channels-update` IPC, Create Video pick sync, zero console errors, unique frame hashes for all 7 screenshots. Six findings were recorded at this checkpoint (BUG-1500..BUG-1505, including the superseded-fix note); the final reconciled ledger is BUG-1500..BUG-1512.

## Renderer SFX and full render evidence

- `node scripts/test-retention-sfx.js`: `RETENTION_SFX PASS 9 / FAIL 0`. Real ffmpeg generation of three synthetic cues, real `finalizeAudio()` mix with two cues into a silent master, `silence_cut` dip, and a no-cue path check.
- `node scripts/qa-retention-render.js`: `RETENTION_RENDER PASS 124 / FAIL 0`. Evidence `screenshots/after/retention-render/evidence.json`: 120/120 templates produced real short clips, 22 ffprobe-verified synthetic WAVs plus 2 dip-only `silence_cut` templates, four `finalizeAudio()` samples (one per family), all with video+audio.
- `node scripts/test-retention-scorer-dryrun.js`: `RETENTION_SCORER PASS 22 / FAIL 0`. Five scripts, 6 scenes each, style sweep over 7 styles, 44/44 base coverage, 8 scene kinds covered, stable seeds and channel variation.

## Real 30-second end-to-end production render

Harness `scripts/qa-retention-e2e.js` uses the real production path: `buildStoryboard()` → `renderStoryboard()` → `FfmpegRenderer.renderVideo()`. It creates four local PNG visuals and four local WAV voices with ffmpeg lavfi, sets four scenes to `duration: 7.5` and the payload to `video_length: 30`, and isolates `VIDPULSE_SETTINGS_DIR`, `APPDATA` and `LOCALAPPDATA` before any engine module is loaded. No real Chrome/Gemini profile or first-party VidPulse media call is used.

Commands:

```
node scripts/qa-retention-e2e.js
VP_E2E_OFF=1 node scripts/qa-retention-e2e.js
```

Verified results:

- Overlay ON: `E2E_RENDER PASS 11 / FAIL 0`; output `screenshots/after/retention-e2e/r65-retention-e2e.mp4`; ffprobe `30.023242s`, 1920×1080, H.264 + AAC, 519,467 bytes.
- Overlay OFF control: `E2E_RENDER PASS 11 / FAIL 0`; output `screenshots/after/retention-e2e/r65-retention-e2e-off.mp4`; ffprobe `30.023242s`, 1920×1080, H.264 + AAC, 502,377 bytes.
- First-scene overlay picks were `hp-archival_cold_open-0`, `rd-scoreboard-1`, `sd-marker_stroke-0` and `sfx-projector_whir-0`.
- SFX cue bases selected across the four scenes: `projector_whir`, `metal_creak`, `pan_whoosh`, `radio_static`.
- Audio proof from the final rerun: ON peak/RMS `-18.156404` / `-32.229225`, OFF peak/RMS `-21.370636` / `-32.481521`; RMS delta `0.252296dB` and peak delta `3.214232dB`, so the synthetic SFX entered the final mix.
- The only accepted render warning is the expected no-Flow local-thumbnail fallback note; all other warnings fail `no-render-warning`.

## Real Create Video UI → AI-image render (scripted, 2026-12-02)

Harness `scripts/qa-create-video-ai-e2e.js` drives the left main Create Video wizard with real UI controls and the real `jobQueue` / renderer. It pastes an 81-word, 30-second documentary script, selects `en-US-CoraNeural` (Microsoft Edge), keeps 16:9, switches the default Web Images card to AI Images only, enables source templates plus the retention/sound overlay, selects **No captions**, then clicks the real Generate button. Flow account discovery and Antigravity credentials use the real user profile; job state, temp media and outputs are isolated.

Verified accounts and form:

- Flow accounts: 1, connected; Antigravity accounts: 2, online.
- Form state: `scriptType=script`, `videoLength=30`, `ratio=16:9`, `voice=en-US-CoraNeural`, `imageSource=ai_images`, `shotTemplates=true`, `retentionTemplates=true`, `caption=none`.
- Payload captured from the real `jobs-enqueue` bridge matches the form exactly, including `template_style:auto` and `template_strength:medium`.

Verified preparation and render:

- Project: `image_source=ai_images`, `video_length=30`, `aspectRatio=16:9`, `captionTemplate=none`, 6 scenes.
- All 6 scenes have Antigravity-written `image_prompt`, real AI image files, source template IDs and all 4 retention families.
- The first Gemini Visuals batch timed out once and the built-in retry produced all 7 images (6 scenes + thumbnail); this was transient and recovered without a product change.
- Final MP4: `screenshots/after/create-video-ai-e2e/create-video-ai-e2e.mp4`, ffprobe `29.489909s`, 1920×1080, H.264 + AAC, 23,251,024 bytes.
- Extracted frames at 1s / 12s / 24s are 2,017,400 / 1,684,449 / 1,498,285 bytes with three distinct hashes, proving real imagery rather than a solid-colour clip. Visual inspection shows a wooden camera on a 1826 Paris rooftop, an engraved metal plate, and period photographic objects. No subtitles are burned in.
- Gate result: `CREATE_VIDEO_AI_E2E PASS 41 / FAIL 0`. Screenshots `01`–`11` cover initial Create Video, script paste, voice, default web state, AI-image switch, templates/retention, No captions, final review, queued job, ready job and completed video.

## ROUND 66 — source templates and retention overlay actually rendered (2026-12-02)

The user correction was accepted: the prior Create Video MP4 carried template/retention metadata but did not visibly compile those systems. Product code now closes that gap.

- `src/engine/ffmpegRenderer.js` compiles selected source film looks into FFmpeg grade filters, draws the source-layout frame, and renders every visual retention base as a real drawbox/drawtext card with a stable red accent bar. Camera-motion templates already drove `scene.motion`; they are preserved.
- `src/engine/localPipelineWorker.js` writes `retentionTemplatesEnabled` and `templateOverlaysEnabled` into `project.json`, and `renderStoryboard()` accepts either flag (or the older source/retention flags) before calling the renderer.
- Sound-design templates with a real primitive (`period_audio`, `drone_bed`, `tension_riser`, `impact_boom`, `whoosh_transition`, `marker_stroke`, `ui_tick`, `heartbeat_pulse`) now become synthetic cues. `ducking_rule` uses the existing music sidechain; `music_arc` remains `NEEDS_RENDERER_WORK`.
- Cue generation is gated by `templateOverlays`, so an overlays-off render is audio-neutral. The cue object schema remains `{at,type,strength}`.
- `finalizeAudio()` adds a bounded silent lavfi base when a cue-only mix has neither voice nor music, fixing a dangling `[mixed]` filtergraph.

Final scripted Create Video rerun through real UI → Flow images → Antigravity prompts → jobQueue → renderer: `CREATE_VIDEO_AI_E2E PASS 52 / FAIL 0`. Form/payload: 81-word script, 30s, 16:9, `en-US-CoraNeural`, AI Images only, source + retention templates ON, captions `none`. Project: 6/6 scenes with AI prompts, AI images, source look, template motion and all four retention families; 10 ON cues vs 0 OFF cues.

Final MP4: `screenshots/after/create-video-ai-e2e/create-video-ai-e2e.mp4`, `29.489909s`, 1920×1080 H.264 + AAC, `24,764,228` bytes. A no-overlay control from the same AI images, voice and camera motion is `screenshots/after/create-video-ai-e2e/control-no-overlays.mp4`, also `29.490s`. Proof at 1s: accent pixel `[215,63,61]` ON vs `[170,175,180]` control (distance 276); saturation `0.98353` ON vs `6.33646` control; audio mean/max `-23.4/-0.8` dB ON vs `-24.3/-6.7` dB control. Frames at 1s/12s/24s are distinct and visually show graded documentary imagery with retention cards, not subtitles. Screenshots `01`–`11` cover every wizard and job state.

A fresh read-only reviewer found six findings; all were fixed and verified. The full A–Z ledger for this closure is `BUGS.md` BUG-1519..BUG-1528. No retention improvement is claimed; `TEMPLATE_PERFORMANCE.md` remains the measurement plan.

## Deferred to renderer workstream

- Native 3D object orbit and true multi-layer 2.5D parallax: `NEEDS_RENDERER_WORK`, not implemented.
- Duplicate transition display names: known cosmetic issue; no rename without explicit user approval.

## Final A–Z audit

Every edited file was re-read and cross-checked. Twenty-nine tracked findings (BUG-1500..BUG-1528) were fixed and verified: the earlier ROUND 65/UI/Create Video findings plus ten ROUND 66 renderer, gating, cue-schema, silent-mix, harness-proof and ledger defects. A fresh read-only reviewer audited the ROUND 66 patch and found six additional defects; all were fixed before the final rerun. The final audit covered cross-surface payload flow, selector collisions and duplicate mounts, `channels-update` validation and scope, FFmpeg filter labels/input indices/cue-file naming, STOPPED handling and non-fatal fallback, byte-identity of the exact 1,348 catalogue (`shot-templates.data.js` SHA `f7102c3067c34f6e…` and `source-templates.cjs` SHA `c6901549caa84cb5…` both match the pre-expansion backup), test non-vacuousness, 30-second production-path duration, environment isolation from real Chrome/Gemini profiles, overlay-off audio neutrality, encoded-frame A/B proof, and final ledger counts. No open bug remains in this workstream.

## Not yet claimed

No retention improvement is claimed. Measurement plan is in `TEMPLATE_PERFORMANCE.md`; any lift must be established by the Phase 10 analytics definition.
