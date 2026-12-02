# ROUND 56 - Autopilot Control Room mirrors the Niche Copier tool

Owner: lead (single-agent completion after the parallel builders hit the
account-wide managed-model quota). No commits were made.

## What the user asked for

1. The Autopilot Control Room must look and behave like the Niche Copier
   screen: first tab **Analyze channel**, second tab **Saved channels**.
2. One click on Analyze runs every Autopilot phase (research -> transcripts ->
   script template -> video ideas -> metadata -> thumbnail template -> channel
   creation -> saved) one after another, with the animated step tracker.
3. Saved channels must offer **View** and **AI analysis**.
4. View must show *everything* for that channel - the former Research...
   Settings tabs belong to the channel, not to a global strip.
5. The "WORKSPACE / channels" side rail must go.
6. Every action must be screenshot-verified before the next one.

## Final UI (what ships)

- Shell: no workspace rail, no 13-tab strip. `#ap2-tabs` holds exactly two
  pills. `#ap2-root.ap2-shell` no longer draws an outer card.
- Analyze channel: one card with the uppercase label
  `YOUTUBE CHANNEL TO ANALYZE`, the URL input and the lime `Analyze channel`
  button, plus the helper line and the live preview card. The stepper is
  hidden until a run exists (reference parity), then shows
  digit -> spinner -> lime check per step with a progress bar and a live
  message (e.g. "Preparing transcripts - 3 real captions").
- Saved channels: `Saved channels` pill carries a count badge. Each saved
  channel is one compact row: logo, name, `Ready` chip, handle/subscribers/
  videos/transcripts/ideas, then **View**, **AI analysis**, and an icon-only
  Delete with inline confirm.
- View: channel head (avatar, name, handle, Analyze another / AI analysis /
  Create video / Start daily run) followed by one card per phase:
  Research, Transcripts, Niche choice, Script template, Video ideas, Metadata,
  Thumbnail template, Channel creation, Jobs, Publishing, Run history,
  Daily history, Settings, then Run stages, template gallery and avatar.
- After Analyze the app lands on Saved channels with that channel's View open;
  no legacy tab can steal the selection any more.

## Engine / bridge (kept from the earlier build, now proven live)

- `main.js` splits the bridge work into visible `research` and `transcripts`
  stages and honours the UI limits (`videosToStudy` 1..15, `transcriptLimit`
  1..5) instead of hard-coded 3/9.
- `youtubeDataApi.fetchResearchContext(source, key, limit)` takes the limit.
- `autopilotEngine` marks `transcripts` as bridge-owned so the tracker shows it
  before the AI stages; caption failures are attributed to `transcripts`.
- `videoDubber` probes yt-dlp versions once and uses the newest binary.
- `autopilot.js` shows `res.error || res.message` so engine failures are never
  silent.

## Verification

- `node scripts/test-round56-control-room.js` - **26/26** static contract
  checks (two tabs, no rail, reference card, 13 phases inline, stepper CSS,
  bridge/engine ownership, limits, yt-dlp probe).
- `node scripts/test-round55-control-room.js` - **113/0** (updated for the
  two-tab strip).
- `node_modules/.bin/electron.cmd scripts/e2e/control-room-analyze.e2e.js` -
  **39/39** on the real channel `https://www.youtube.com/@alex_lastclimb/videos`,
  1440/768/375 screenshots, real key, real yt-dlp captions, real Antigravity
  stages: 15 videos, 3 captions from `yt-dlp-vtt`, 6 ideas, template, metadata,
  thumbnail template and brand plan persisted.
- `scripts/e2e/ui-probe.js` - **0 problems**: screenshot after every step
  (analyze -> type -> preview -> saved -> View -> 8 scroll positions -> back),
  scroll offsets asserted, no horizontal overflow, 14 phase sections present.

## Evidence

- `screenshots/after/round56-e2e/` - 01..09 PNGs + `evidence.json` (39 checks).
- `screenshots/after/round56c-probe/` - 01..11 PNGs + `probe.json` (0 problems).

## Notes

- The parallel build (5 builders) was attempted first; three returned usable
  code before the account hit `managed_model_quota_exhausted`, so the shell,
  home views, engine and QA were finished directly.
- `docs/round56/` keeps the two scout reports (engine chain, UI comparison).
- A running dev instance must be restarted to see these changes.
