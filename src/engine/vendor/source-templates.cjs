var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// scripts/template-bridge-logic.ts
var template_bridge_logic_exports = {};
__export(template_bridge_logic_exports, {
  CATEGORY_LABEL: () => CATEGORY_LABEL,
  STYLE_LABELS: () => STYLE_LABELS,
  STYLE_PRESETS: () => STYLE_PRESETS,
  TEMPLATES: () => TEMPLATES,
  TEMPLATE_TOTAL: () => TEMPLATE_TOTAL,
  byBase: () => byBase,
  detectMood: () => detectMood,
  detectSceneKind: () => detectSceneKind,
  hash: () => hash,
  pickForScene: () => pickForScene,
  resolve: () => resolve,
  topPicks: () => topPicks
});
module.exports = __toCommonJS(template_bridge_logic_exports);

// ../videosprint-final-stage-v1-main (1)/videosprint-final-stage-v1-main/src/lib/presets.ts
var L = (a, b, k) => a + (b - a) * k;
var io = (x) => x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
var out3 = (x) => 1 - (1 - x) ** 3;
var outExpo = (x) => x >= 1 ? 1 : 1 - 2 ** (-10 * x);
var back = (x) => 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2;
var noise = (k, f, seed) => Math.sin(k * f + seed) * 0.6 + Math.sin(k * f * 2.3 + seed * 1.7) * 0.4;
var lin = (s, x = [0, 0], y = [0, 0], r = [0, 0], e = io) => (k) => {
  const q = e(k);
  return { s: L(s[0], s[1], q), x: L(x[0], x[1], q), y: L(y[0], y[1], q), r: L(r[0], r[1], q) };
};
var shake = (amp, s = 1.08, drift = [0, 0]) => (k) => ({ s, x: L(drift[0], drift[1], k) + noise(k, 40, 1) * amp, y: noise(k, 33, 4) * amp, r: noise(k, 21, 7) * amp * 25 });
var MOTIONS = [
  ["pushslow", "Slow Push-In", lin([1, 1.08])],
  ["pushfast", "Fast Push-In", lin([1, 1.25], void 0, void 0, void 0, out3)],
  ["pullslow", "Slow Pull-Out", lin([1.12, 1])],
  ["pullfast", "Fast Pull-Out", lin([1.3, 1], void 0, void 0, void 0, out3)],
  ["dollyleft", "Dolly Left", lin([1.12, 1.12], [0.04, -0.04])],
  ["dollyright", "Dolly Right", lin([1.12, 1.12], [-0.04, 0.04])],
  ["craneup", "Crane Up", lin([1.15, 1.15], [0, 0], [0.05, -0.05])],
  ["cranedown", "Crane Down", lin([1.15, 1.15], [0, 0], [-0.05, 0.05])],
  ["pushleft", "Push In + Left", lin([1, 1.16], [0, -0.04])],
  ["pushright", "Push In + Right", lin([1, 1.16], [0, 0.04])],
  ["pushup", "Push In + Up", lin([1, 1.16], [0, 0], [0, -0.04])],
  ["pushdown", "Push In + Down", lin([1, 1.16], [0, 0], [0, 0.04])],
  ["pullleft", "Pull Out + Left", lin([1.18, 1], [0.04, 0])],
  ["pullright", "Pull Out + Right", lin([1.18, 1], [-0.04, 0])],
  ["orbitleft", "Orbit Left", lin([1.15, 1.15], [0.04, -0.04], [0, 0], [-3, 3])],
  ["orbitright", "Orbit Right", lin([1.15, 1.15], [-0.04, 0.04], [0, 0], [3, -3])],
  ["rollcw", "Roll Clockwise", lin([1.18, 1.18], [0, 0], [0, 0], [-4, 4])],
  ["rollccw", "Roll Counter-Clockwise", lin([1.18, 1.18], [0, 0], [0, 0], [4, -4])],
  ["dutch", "Dutch Angle", lin([1.2, 1.24], [0, 0], [0, 0], [-6, -3])],
  ["handheld", "Handheld", shake(6e-3)],
  ["walk", "Handheld Walk", shake(8e-3, 1.12, [0.03, -0.03])],
  ["quake", "Earthquake", shake(0.02, 1.14)],
  ["snapzoom", "Snap Zoom", lin([1, 1.3], void 0, void 0, void 0, (k) => outExpo(Math.min(1, k * 3)))],
  ["crashzoom", "Crash Zoom", lin([1, 1.6], void 0, void 0, void 0, (k) => outExpo(Math.min(1, k * 2)))],
  ["punch", "Zoom Punch", (k) => ({ s: 1 + 0.15 * Math.max(0, 1 - Math.abs(k * 4 - 1)), x: 0, y: 0, r: 0 })],
  ["heartbeat", "Heartbeat", (k) => ({ s: 1.04 + 0.06 * (Math.max(0, Math.sin(k * Math.PI * 4)) ** 8 + 0.6 * Math.max(0, Math.sin(k * Math.PI * 4 - 0.6)) ** 8), x: 0, y: 0, r: 0 })],
  ["drift", "Drift", lin([1.08, 1.1], [-0.015, 0.015], [0.01, -0.01])],
  ["float", "Float", (k) => ({ s: 1.1, x: 0, y: Math.sin(k * Math.PI * 2) * 0.02, r: 0 })],
  ["sway", "Sway", (k) => ({ s: 1.12, x: Math.sin(k * Math.PI * 2) * 0.025, y: 0, r: Math.sin(k * Math.PI * 2) * 1.5 })],
  ["spiralin", "Spiral In", lin([1, 1.3], [0, 0], [0, 0], [0, 8])],
  ["spiralout", "Spiral Out", lin([1.3, 1], [0, 0], [0, 0], [-8, 0])],
  ["vertigo", "Vertigo Dolly", lin([1.25, 1.02], [0, 0], [0.02, -0.02])],
  ["reveal", "Wide Reveal Pan", lin([1.28, 1.28], [0.09, -0.09])],
  ["sweep", "Diagonal Sweep", lin([1.3, 1.3], [0.08, -0.08], [0.06, -0.06])],
  ["cornertl", "Into Top-Left", lin([1, 1.2], [0, 0.06], [0, 0.05])],
  ["cornertr", "Into Top-Right", lin([1, 1.2], [0, -0.06], [0, 0.05])],
  ["cornerbl", "Into Bottom-Left", lin([1, 1.2], [0, 0.06], [0, -0.05])],
  ["cornerbr", "Into Bottom-Right", lin([1, 1.2], [0, -0.06], [0, -0.05])],
  ["kenburns", "Ken Burns", lin([1, 1.14], [0, -0.025], [0, -0.012])],
  ["kenburnsrev", "Ken Burns Reverse", lin([1.14, 1], [-0.025, 0], [-0.012, 0])],
  ["stepzoom", "Step Zoom", (k) => ({ s: 1 + 0.08 * Math.min(3, Math.floor(k * 3.999) + out3(k * 4 % 1) * (k < 0.75 ? 1 : 0)), x: 0, y: 0, r: 0 })],
  ["bounce", "Bounce In", lin([1, 1.18], void 0, void 0, void 0, (k) => back(Math.min(1, k * 1.6)))],
  ["wobble", "Wobble", (k) => ({ s: 1.12, x: 0, y: 0, r: Math.sin(k * Math.PI * 6) * 2 * (1 - k * 0.5) })],
  ["glide", "Long Glide", lin([1.3, 1.3], [0.1, -0.1], void 0, void 0, (k) => k)],
  ["rise", "Rise Up", lin([1.05, 1.18], [0, 0], [0.05, -0.05])],
  ["sink", "Sink Down", lin([1.18, 1.05], [0, 0], [-0.05, 0.05])],
  ["parallax", "Parallax Slide", lin([1.25, 1.25], [0.08, -0.08], [0.01, -0.01], void 0, (k) => k)],
  ["tracking", "Tracking Shot", (k) => ({ s: 1.2, x: L(0.07, -0.07, k) + noise(k, 50, 2) * 2e-3, y: noise(k, 40, 3) * 2e-3, r: 0 })],
  ["whipin", "Whip In", lin([1.15, 1.12], [0.2, 0], void 0, void 0, (k) => outExpo(Math.min(1, k * 2.5)))],
  ["settle", "Settle", (k) => ({ s: 1 + 0.25 * Math.exp(-5 * k) * Math.cos(k * 14), x: 0, y: 0, r: 0 })],
  // From the shared documentary breakdown (drone / rail infrastructure edit).
  ["dronepush", "Forward Drone Push", lin([1, 1.05], void 0, void 0, void 0, (k) => k)],
  ["aerialorbit", "Aerial Tracking Orbit", lin([1.14, 1.14], [0.045, -0.045], [0, 0], [-1.5, 1.5], (k) => k)],
  ["escalator", "Escalator Tilt-Down", lin([1.14, 1.16], [0, 0], [-0.045, 0.045], void 0, (k) => k)],
  ["lowtiltup", "Low-Angle Tilt-Up", lin([1.14, 1.14], [0, 0], [0.05, -0.05], [0, 0], io)],
  ["telepan", "Telephoto Slow Pan", lin([1.22, 1.22], [0.03, -0.03], void 0, void 0, (k) => k)],
  ["topdown", "Top-Down Tracking", lin([1.16, 1.16], [0, 0], [0.04, -0.04], [0, 0], (k) => k)],
  ["nightrotate", "Night Aerial Rotation", lin([1.16, 1.2], [0, 0], [0, 0], [-2.5, 2.5], (k) => k)],
  ["backdolly", "Slow Backward Dolly", lin([1.08, 1], void 0, void 0, void 0, (k) => k)],
  ["rushforward", "Fast Rush Forward", (k) => ({ s: 1 + 0.12 * k, x: noise(k, 60, 5) * 2e-3, y: noise(k, 55, 9) * 2e-3, r: 0 })],
  ["speedramp", "Timelapse Speed Ramp", lin([1, 1.12], [0, -0.03], void 0, void 0, (k) => k ** 3)],
  ["whiptilt", "Whip Tilt", lin([1.22, 1.14], [0, 0], [0.3, 0], void 0, (k) => outExpo(Math.min(1, k * 2.5)))],
  ["rackfocus", "Rack Focus", lin([1.02, 1.1], [0, 0], [0, 8e-3], void 0, (k) => outExpo(Math.min(1, k * 1.8)))],
  // Premium round 3 (VidRush / Dhruv Rathee / Fern level): ultra-smooth and combined moves.
  ["pushultra", "Ultra-Slow Push-In", lin([1, 1.035], void 0, void 0, void 0, (k) => k)],
  ["pullultra", "Ultra-Slow Pull-Out", lin([1.05, 1], void 0, void 0, void 0, (k) => k)],
  ["cranepush", "Crane Up + Push-In", lin([1, 1.12], [0, 0.01], [0.045, -0.03], void 0, (k) => k)],
  ["cranepull", "Crane Down + Pull-Out", lin([1.14, 1], [-0.01, 0], [-0.045, 0.03], void 0, (k) => k)],
  ["shoulder", "Over-the-Shoulder Push", (k) => ({ s: 1 + 0.09 * k, x: Math.sin(k * Math.PI) * 0.012, y: 0, r: Math.sin(k * Math.PI) * 0.9 })],
  ["follow", "Follow Shot", (k) => ({ s: 1.16, x: L(0.05, -0.05, k) + noise(k, 30, 6) * 2e-3, y: Math.sin(k * Math.PI * 3) * 4e-3, r: 0 })]
];
var MOTION_FN = new Map(MOTIONS.map(([b, , f]) => [b, f]));
var C = (c) => ({ o: 1, x: 0, y: 0, s: 1, sx: 1, r: 0, blur: 0, bright: 1, sepia: 0, hue: 0, ...c });
var circle = (cx, cy, r, n = 36) => Array.from({ length: n }, (_, i) => {
  const a = i / n * Math.PI * 2;
  return [cx + Math.cos(a) * r * (9 / 16), cy + Math.sin(a) * r];
});
var bounceOut = (x) => {
  const n = 7.5625, d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
  if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
  return n * (x -= 2.625 / d) * x + 0.984375;
};
var CUTS = [
  ["diagwipe", "Diagonal Wipe", (p) => C({ clip: [[0, 0], [p * 2, 0], [p * 2 - 1, 1], [0, 1]] })],
  ["diamond", "Diamond", (p) => C({ clip: [[0.5, 0.5 - p * 1.1], [0.5 + p * 1.1, 0.5], [0.5, 0.5 + p * 1.1], [0.5 - p * 1.1, 0.5]] })],
  ["blinds", "Venetian Blinds", (p) => {
    const n = 7, h = 1 / n;
    const pts = [];
    for (let i = 0; i < n; i++) pts.push([0, i * h], [1, i * h], [1, i * h + h * p], [0, i * h + h * p]);
    return C({ clip: pts });
  }],
  ["bars", "Vertical Bars", (p) => {
    const n = 8, w = 1 / n;
    const pts = [];
    for (let i = 0; i < n; i++) pts.push([i * w, 1], [i * w, 0], [i * w + w * p, 0], [i * w + w * p, 1]);
    return C({ clip: pts });
  }],
  ["clock", "Clock Wipe", (p) => {
    const pts = [[0.5, 0.5]];
    const n = 40;
    for (let i = 0; i <= n; i++) {
      const a = -Math.PI / 2 + i / n * p * Math.PI * 2;
      pts.push([0.5 + Math.cos(a) * 1.2, 0.5 + Math.sin(a) * 1.2]);
    }
    return C({ clip: pts });
  }],
  ["barn", "Barn Doors", (p) => C({ clip: [[0.5 - p / 2, 0], [0.5 + p / 2, 0], [0.5 + p / 2, 1], [0.5 - p / 2, 1]] })],
  ["splitv", "Split Open", (p) => C({ clip: [[0, 0.5 - p / 2], [1, 0.5 - p / 2], [1, 0.5 + p / 2], [0, 0.5 + p / 2]] })],
  ["corner", "Corner Circle", (p) => C({ clip: circle(0, 1, p * 2) })],
  ["ink", "Ink Bleed", (p) => C({ clip: circle(0.5, 0.5, p * 1.3 + Math.sin(p * 20) * 0.02 * (1 - p), 48), blur: (1 - p) * 1.2 })],
  ["burn", "Film Burn", (p) => C({ bright: 1 + (1 - p) * 2.5, sepia: 1 - p, o: Math.min(1, p * 2) })],
  ["zoomthru", "Zoom Through", (p) => C({ s: 2 - p, blur: (1 - p) * 2, o: p })],
  ["spin", "Spin In", (p) => C({ r: -90 * (1 - p), s: 0.4 + 0.6 * p, o: p })],
  ["drop", "Bounce Drop", (p) => C({ y: -(1 - bounceOut(p)) })],
  ["rise", "Rise", (p) => C({ y: (1 - p) * 0.6, s: 0.92 + 0.08 * p, o: p })],
  ["shrink", "Shrink In", (p) => C({ s: 1.6 - 0.6 * p, o: p })],
  ["squeeze", "Squeeze", (p) => C({ sx: Math.max(0.02, p), o: Math.min(1, p * 1.5) })],
  ["page", "Page Turn", (p) => C({ sx: Math.max(0.02, p), x: -(1 - p) / 2, bright: 0.6 + 0.4 * p })],
  ["luma", "Luma Fade", (p) => C({ bright: 1 + (1 - p) * 3, o: p })],
  ["chroma", "Colour Shift", (p) => C({ hue: (1 - p) * 180, o: p })],
  ["curtain", "Curtain Drop", (p) => C({ clip: [[0, 0], [1, 0], [1, p], [0, p]] })],
  ["boxin", "Box In", (p) => C({ clip: [[0.5 - p / 2, 0.5 - p / 2], [0.5 + p / 2, 0.5 - p / 2], [0.5 + p / 2, 0.5 + p / 2], [0.5 - p / 2, 0.5 + p / 2]] })],
  ["pixel", "Defocus", (p) => C({ blur: (1 - p) * 3, bright: 1 + (1 - p) * 0.6, o: Math.min(1, p * 1.4) })],
  ["exposure", "Over-Exposure", (p) => C({ bright: 1 + (1 - p) * 5 })],
  ["slidediag", "Slide Diagonal", (p) => C({ x: 1 - p, y: 1 - p })],
  ["swirl", "Swirl", (p) => C({ r: 180 * (1 - p), s: 0.2 + 0.8 * p, o: p })],
  ["flashcut", "Flash Cut (white frame)", (p) => C({ bright: p < 0.3 ? 9 : 1 + (1 - p) * 2 })],
  ["melt", "Dream Melt", (p) => C({ blur: (1 - p) * 18, s: 1 + (1 - p) * 0.18, o: p })],
  ["shakecut", "Shake Impact", (p) => C({ x: noise(p, 55, 3) * 0.06 * (1 - p), y: noise(p, 47, 9) * 0.05 * (1 - p), r: noise(p, 31, 2) * 2 * (1 - p), s: 1.06, o: Math.min(1, p * 3) })],
  ["lightsweep", "Light Sweep", (p) => C({ o: p, bright: 1 + Math.sin(p * Math.PI) * 1.4, blur: (1 - p) * 2, x: (1 - p) * 0.1 })],
  ["colorflash", "Colour Flash", (p) => C({ o: Math.min(1, p * 2.5), bright: 1 + (1 - p) * 2.6, sepia: 1 - p, hue: (1 - p) * -50 })],
  ["cornerpush", "Corner Push", (p) => C({ x: (1 - p) * 0.5, y: (1 - p) * 0.4, s: 1 + (1 - p) * 0.4, o: Math.min(1, p * 2) })],
  ["prism", "Prism Shift", (p) => C({ o: p, r: (1 - p) * 12, s: 1.25 - 0.25 * p, hue: (1 - p) * 90, blur: (1 - p) * 4 })],
  ["morph", "Shape Morph", (p) => C({ o: p, s: 0.88 + 0.12 * p, sx: 1 + 0.18 * (1 - p), blur: (1 - p) * 1.6, r: (1 - p) * 4 })],
  ["paperwipe", "Paper Wipe", (p) => C({ clip: [[0, 0], [p * 2, 0], [p * 2 - 1, 1], [0, 1]], bright: 1 + Math.sin(p * Math.PI) * 0.35, sepia: Math.sin(p * Math.PI) * 0.25 })],
  // Premium round 3: invisible matches, soft dissolves and impact cuts.
  ["matchcut", "Invisible Match Cut", (p) => C({ o: Math.min(1, p * 1.6), s: 1 + (1 - p) * 0.06, blur: (1 - p) * 0.6 })],
  ["matchzoom", "Match Zoom", (p) => C({ o: Math.min(1, p * 1.4), s: 1.28 - 0.28 * p, blur: (1 - p) * 1.2 })],
  ["whipup", "Whip Up", (p) => C({ y: 1 - p, blur: (1 - p) * 3.2, o: Math.min(1, p * 1.7) })],
  ["softdissolve", "Soft Dissolve", (p) => C({ o: p, s: 1.045 - 0.045 * p })],
  ["zoomimpact", "Zoom Impact", (p) => C({ o: Math.min(1, p * 2.6), s: 1.5 - 0.5 * p, blur: (1 - p) * 1.4 })],
  ["smear", "Directional Blur", (p) => C({ x: (1 - p) * 0.35, blur: (1 - p) * 7, o: Math.min(1, p * 1.6) })]
];
var CUT_FN = new Map(CUTS.map(([b, , f]) => [b, f]));
var P_ = (p) => p;
var PRESETS = [
  ["polaroid", "Polaroid Snapshot", P_({ bg: "blur", win: [0.3, 0.12, 0.4, 0.62], rot: -4, frame: "polaroid", text: "hand", tpos: [0.5, 0.86], enter: "drop", deco: ["tape"] })],
  ["polaroid2", "Polaroid Pair", P_({ bg: "paper", win: [0.1, 0.16, 0.36, 0.56], rot: -6, frame: "polaroid", win2: [0.54, 0.2, 0.36, 0.56], rot2: 5, text: "hand", tpos: [0.5, 0.9], enter: "drop", deco: ["pins"] })],
  ["filmstrip", "Film Strip", P_({ bg: "ink", win: [0.12, 0.2, 0.76, 0.6], frame: "film", text: "caps", tpos: [0.5, 0.9], deco: ["sprockets"], enter: "slide" })],
  ["magazine", "Magazine Cover", P_({ bg: "media", win: [0, 0, 1, 1], frame: "none", text: "serif", tpos: [0.5, 0.18], size: 7.5, deco: ["rule", "number"], enter: "fade" })],
  ["phone", "Phone Screen", P_({ bg: "tone", win: [0.38, 0.06, 0.24, 0.88], frame: "phone", text: "caps", tpos: [0.2, 0.5], tw: 0.28, align: "left", enter: "slide" })],
  ["newspaper", "Newspaper Clipping", P_({ bg: "paper", win: [0.52, 0.18, 0.4, 0.58], rot: 2, frame: "torn", text: "news", tpos: [0.27, 0.45], tw: 0.38, enter: "drop", deco: ["redline"] })],
  ["beforeafter", "Before / After", P_({ bg: "ink", win: [0.03, 0.12, 0.46, 0.7], frame: "border", win2: [0.51, 0.12, 0.46, 0.7], text: "label", tpos: [0.5, 0.9], deco: ["arrow"], enter: "pop" })],
  ["ranking", "Ranking Number", P_({ bg: "navy", win: [0.4, 0.1, 0.55, 0.8], frame: "round", text: "big", tpos: [0.2, 0.5], enter: "slide", deco: ["number"] })],
  ["quotecard", "Quote Card", P_({ bg: "tone", win: [0.06, 0.15, 0.32, 0.7], frame: "circle", text: "serif", tpos: [0.66, 0.5], tw: 0.5, size: 3.6, deco: ["quote"], enter: "fade" })],
  ["social", "Social Post", P_({ bg: "blur", win: [0.32, 0.2, 0.36, 0.52], frame: "card", text: "label", tpos: [0.5, 0.13], deco: ["likes"], enter: "pop" })],
  ["document", "Document Zoom", P_({ bg: "paper", win: [0.2, 0.08, 0.6, 0.84], rot: -1.5, frame: "border", text: "stamp", tpos: [0.72, 0.78], deco: ["stamp"], enter: "zoom" })],
  ["spotlight", "Spotlight", P_({ bg: "ink", win: [0.25, 0.05, 0.5, 0.9], frame: "circle", text: "caps", tpos: [0.5, 0.92], enter: "zoom" })],
  ["tv", "Old TV", P_({ bg: "ink", win: [0.18, 0.1, 0.64, 0.74], frame: "tv", text: "mono", tpos: [0.5, 0.93], deco: ["scan"], enter: "fade" })],
  ["browser", "Browser Window", P_({ bg: "grid", win: [0.1, 0.1, 0.8, 0.8], frame: "browser", text: "none", enter: "pop" })],
  ["scrapbook", "Scrapbook", P_({ bg: "paper", win: [0.08, 0.14, 0.44, 0.62], rot: 3, frame: "tape", text: "hand", tpos: [0.74, 0.45], tw: 0.36, enter: "drop", deco: ["tape"] })],
  ["evidence", "Evidence Board", P_({ bg: "dots", win: [0.12, 0.12, 0.34, 0.5], rot: -3, frame: "polaroid", win2: [0.56, 0.3, 0.34, 0.5], rot2: 4, text: "hand", tpos: [0.3, 0.86], deco: ["pins", "redline"], enter: "pop" })],
  ["thirds", "Rule of Thirds", P_({ bg: "ink", win: [0.34, 0, 0.66, 1], frame: "none", text: "big", tpos: [0.17, 0.5], tw: 0.28, align: "left", enter: "slide" })],
  ["thirdsl", "Thirds Left", P_({ bg: "ink", win: [0, 0, 0.62, 1], frame: "none", text: "caps", tpos: [0.81, 0.5], tw: 0.32, enter: "slide" })],
  ["triptych", "Triptych", P_({ bg: "ink", win: [0.02, 0.1, 0.3, 0.8], frame: "round", win2: [0.68, 0.1, 0.3, 0.8], text: "caps", tpos: [0.5, 0.5], tw: 0.32, enter: "pop" })],
  ["circlefocus", "Circle Focus", P_({ bg: "blur", win: [0.32, 0.1, 0.36, 0.8], frame: "circle", text: "caps", tpos: [0.5, 0.93], deco: ["corners"], enter: "zoom" })],
  ["cinemascope", "Cinemascope", P_({ bg: "ink", win: [0, 0.14, 1, 0.72], frame: "none", text: "serif", tpos: [0.5, 0.93], size: 2.4, enter: "fade" })],
  ["vertical", "Vertical Clip", P_({ bg: "blur", win: [0.36, 0, 0.28, 1], frame: "none", text: "label", tpos: [0.82, 0.5], tw: 0.28, enter: "fade" })],
  ["cardstack", "Card Stack", P_({ bg: "tone", win: [0.2, 0.14, 0.5, 0.66], rot: -3, frame: "card", win2: [0.3, 0.2, 0.5, 0.66], rot2: 3, text: "caps", tpos: [0.5, 0.93], enter: "pop" })],
  ["tilecard", "Tilted Card", P_({ bg: "grid", win: [0.22, 0.12, 0.56, 0.7], rot: -5, frame: "card", text: "label", tpos: [0.5, 0.92], enter: "tilt" })],
  ["rec", "Camcorder REC", P_({ bg: "media", win: [0, 0, 1, 1], frame: "none", text: "mono", tpos: [0.5, 0.9], deco: ["rec", "corners"], enter: "fade" })],
  ["viewfinder", "Viewfinder", P_({ bg: "media", win: [0, 0, 1, 1], frame: "none", text: "none", deco: ["corners", "rec"], enter: "fade" })],
  ["stamp", "Rubber Stamp", P_({ bg: "media", win: [0, 0, 1, 1], frame: "none", text: "stamp", tpos: [0.5, 0.5], deco: ["stamp"], enter: "zoom" })],
  ["chapter", "Chapter Number", P_({ bg: "ink", win: [0.5, 0, 0.5, 1], frame: "none", text: "serif", tpos: [0.25, 0.55], tw: 0.4, size: 4, deco: ["number", "rule"], enter: "slide" })],
  ["bigword", "Big Word Over", P_({ bg: "media", win: [0, 0, 1, 1], frame: "none", text: "big", tpos: [0.5, 0.5], size: 11, enter: "zoom" })],
  ["boxcaption", "Boxed Caption", P_({ bg: "media", win: [0, 0, 1, 1], frame: "none", text: "label", tpos: [0.5, 0.82], enter: "slide" })],
  ["sidebar", "Side Panel", P_({ bg: "media", win: [0, 0, 1, 1], frame: "none", text: "caps", tpos: [0.16, 0.5], tw: 0.26, align: "left", deco: ["bars"], enter: "slide" })],
  ["frame", "Gallery Frame", P_({ bg: "paper", win: [0.2, 0.1, 0.6, 0.72], frame: "border", text: "serif", tpos: [0.5, 0.91], size: 2.4, enter: "fade" })],
  ["window", "Rounded Window", P_({ bg: "tone", win: [0.06, 0.08, 0.88, 0.84], frame: "round", text: "label", tpos: [0.5, 0.88], enter: "zoom" })],
  ["duo", "Duo Stack", P_({ bg: "ink", win: [0, 0, 1, 0.5], frame: "none", win2: [0, 0.5, 1, 0.5], text: "label", tpos: [0.5, 0.5], enter: "slide" })],
  ["inset", "Corner Inset", P_({ bg: "media", win: [0, 0, 1, 1], frame: "none", win2: [0.66, 0.06, 0.3, 0.3], text: "label", tpos: [0.5, 0.88], enter: "pop" })],
  ["mosaic", "Mosaic", P_({ bg: "ink", win: [0.02, 0.04, 0.62, 0.92], frame: "round", win2: [0.66, 0.04, 0.32, 0.45], text: "caps", tpos: [0.82, 0.76], tw: 0.3, enter: "pop" })],
  ["ticket", "Ticket Stub", P_({ bg: "navy", win: [0.1, 0.22, 0.42, 0.56], frame: "card", text: "stamp", tpos: [0.73, 0.5], tw: 0.36, deco: ["stamp"], enter: "slide" })],
  ["postcard", "Postcard", P_({ bg: "paper", win: [0.1, 0.14, 0.5, 0.66], rot: -2, frame: "border", text: "hand", tpos: [0.78, 0.48], tw: 0.3, deco: ["stamp"], enter: "drop" })],
  ["blueprint", "Blueprint", P_({ bg: "grid", win: [0.15, 0.15, 0.7, 0.62], frame: "border", text: "mono", tpos: [0.5, 0.88], deco: ["corners"], enter: "fade" })],
  ["noirbars", "Noir Blinds", P_({ bg: "media", win: [0, 0, 1, 1], frame: "none", text: "serif", tpos: [0.5, 0.85], deco: ["bars"], enter: "fade" })],
  ["headlinebar", "Headline Strip", P_({ bg: "media", win: [0, 0, 1, 1], frame: "none", text: "news", tpos: [0.5, 0.86], enter: "slide" })],
  ["listicle", "Listicle Number", P_({ bg: "media", win: [0, 0, 1, 1], frame: "none", text: "caps", tpos: [0.5, 0.86], deco: ["number"], enter: "pop" })],
  ["arrowpoint", "Arrow Callout", P_({ bg: "media", win: [0, 0, 1, 1], frame: "none", text: "label", tpos: [0.24, 0.2], deco: ["arrow"], enter: "pop" })],
  ["redcircle", "Red Circle Mark", P_({ bg: "media", win: [0, 0, 1, 1], frame: "none", text: "label", tpos: [0.5, 0.88], deco: ["redline"], enter: "fade" })],
  ["dotsbg", "Dot Pattern Card", P_({ bg: "dots", win: [0.08, 0.14, 0.5, 0.72], frame: "round", text: "big", tpos: [0.79, 0.5], tw: 0.36, enter: "pop" })],
  ["stripes", "Striped Poster", P_({ bg: "stripes", win: [0.28, 0.1, 0.44, 0.7], frame: "border", text: "caps", tpos: [0.5, 0.91], enter: "zoom" })],
  ["torn", "Torn Paper", P_({ bg: "tone", win: [0.08, 0.12, 0.84, 0.66], frame: "torn", text: "hand", tpos: [0.5, 0.9], enter: "drop" })],
  ["monitor", "Monitor Wall", P_({ bg: "ink", win: [0.04, 0.12, 0.44, 0.6], frame: "tv", win2: [0.52, 0.12, 0.44, 0.6], text: "mono", tpos: [0.5, 0.88], deco: ["scan"], enter: "fade" })],
  ["profile", "Profile Card", P_({ bg: "navy", win: [0.1, 0.18, 0.28, 0.64], frame: "circle", text: "big", tpos: [0.66, 0.5], tw: 0.5, align: "left", deco: ["rule"], enter: "slide" })],
  ["minimal", "Minimal Frame", P_({ bg: "paper", win: [0.08, 0.1, 0.84, 0.66], frame: "none", text: "serif", tpos: [0.5, 0.88], size: 2.6, enter: "fade" })],
  // From the shared documentary breakdown: full-bleed footage with credit + channel mark, red stat banner, location label, title card.
  ["docfull", "Doc Full Bleed (logo)", P_({ bg: "media", win: [0, 0, 1, 1], frame: "none", text: "none", deco: ["credit", "logo"], enter: "fade" })],
  ["redstat", "Red Stat Banner", P_({ bg: "media", win: [0, 0, 1, 1], frame: "none", text: "redstat", tpos: [0.5, 0.85], tw: 0.7, size: 4, deco: ["credit", "logo"], enter: "pop" })],
  ["location", "Location Label", P_({ bg: "media", win: [0, 0, 1, 1], frame: "none", text: "location", tpos: [0.5, 0.82], tw: 0.7, size: 3.4, deco: ["credit", "logo"], enter: "fade" })],
  ["doctitle", "Documentary Title Card", P_({ bg: "media", win: [0, 0, 1, 1], frame: "none", text: "doctitle", tpos: [0.5, 0.5], tw: 0.8, size: 4.4, deco: ["logo"], enter: "fade" })],
  ["stickynote", "Sticky Note", P_({ bg: "tone", win: [0.28, 0.14, 0.44, 0.58], rot: 2, frame: "card", text: "hand", tpos: [0.5, 0.84], deco: ["pins"], enter: "drop" })],
  ["foldmap", "Folded Map", P_({ bg: "paper", win: [0.12, 0.12, 0.62, 0.7], rot: -2, frame: "border", text: "label", tpos: [0.5, 0.9], deco: ["corners"], enter: "zoom" })],
  ["redaction", "Typewriter Redaction", P_({ bg: "paper", win: [0.14, 0.1, 0.72, 0.78], frame: "border", text: "mono", tpos: [0.5, 0.92], deco: ["redline"], enter: "fade" })]
];
var PRESET_MAP = new Map(PRESETS.map(([b, , p]) => [b, p]));
var TWO_WINDOW = new Set(PRESETS.filter(([, , p]) => p.win2).map(([b]) => b));
var MAP_BASES = [
  ["maphighlight", "Map \xB7 Country Highlight"],
  ["maproute", "Map \xB7 Route Line"],
  ["mapflight", "Map \xB7 Flight Arc"],
  ["mapzoom", "Map \xB7 Globe to Place Zoom"],
  ["mappin", "Map \xB7 Pin Drop"],
  ["mappulse", "Map \xB7 Pulse Rings"],
  ["maparrows", "Map \xB7 Battle Arrows"],
  ["mapglobe", "Map \xB7 Spinning Globe"],
  ["mapdots", "Map \xB7 Many Pins"],
  ["mapcompare", "Map \xB7 Two Countries"],
  ["mapvintage", "Map \xB7 Vintage Route"],
  ["mapnight", "Map \xB7 Night Lights"],
  ["mapoutline", "Map \xB7 Border Draw"],
  ["maplabel", "Map \xB7 Big Label"],
  ["mapradar", "Map \xB7 Radar Sweep"],
  ["maptopo", "Map \xB7 Topographic Relief"],
  ["mapweather", "Map \xB7 Weather Overlay"],
  ["maphistory", "Map \xB7 Border Change"],
  ["mapheat", "Map \xB7 Heatmap Overlay"]
];
var MAP_SET = new Set(MAP_BASES.map(([b]) => b));

// ../videosprint-final-stage-v1-main (1)/videosprint-final-stage-v1-main/src/lib/templates.ts
var speeds = ["Gentle", "Slow", "Steady", "Brisk", "Fast"];
var motionBases = [
  ["zoomin", "Zoom In"],
  ["zoomout", "Zoom Out"],
  ["panleft", "Pan Left"],
  ["panright", "Pan Right"],
  ["panup", "Tilt Up"],
  ["pandown", "Tilt Down"],
  ["rotate", "Rotate Zoom"],
  ["diag", "Diagonal Drift"],
  ["tilt", "Parallax Swing"],
  ["breathe", "Breathe"]
];
var titleLooks = [
  ["serif", "Cinema Serif"],
  ["caps", "Wide Caps"],
  ["mono", "Typewriter"],
  ["boxed", "Boxed Label"],
  ["bar", "Accent Bar"],
  ["outline", "Outline"],
  ["center", "Center Stage"],
  ["chapter", "Chapter Card"],
  ["stack", "Stacked"],
  ["glow", "Neon Glow"],
  ["impact", "Impact Title"],
  ["shadow", "Deep Shadow"]
];
var entrances = [["fadeup", "Rise"], ["slide", "Slide"], ["scale", "Grow"], ["blur", "Focus"], ["spread", "Spread"]];
var textLooks = [
  ["lower", "Lower Caption"],
  ["subtitle", "Subtitle"],
  ["pill", "Pill"],
  ["quote", "Pull Quote"],
  ["kicker", "Kicker"],
  ["top", "Top Banner"],
  ["side", "Side Note"],
  ["big", "Big Statement"],
  ["ticker", "News Ticker"],
  ["highlight", "Highlighter"],
  ["frost", "Frosted Glass"],
  ["flap", "Split-Flap"],
  ["hand", "Handwritten"],
  ["glitch", "Glitch Text"],
  ["underline", "Underline Reveal"]
];
var textAnims = [["fadeup", "Fade"], ["drop", "Drop"], ["pop", "Pop"], ["wipe", "Wipe"], ["flip", "Flip"], ["type", "Typewriter"], ["scatter", "Scatter In"], ["impact", "Impact Settle"]];
var transBases = [
  ["fade", "Crossfade"],
  ["left", "Slide Left"],
  ["right", "Slide Right"],
  ["up", "Slide Up"],
  ["zoomin", "Zoom Through"],
  ["zoomout", "Zoom Back"],
  ["blur", "Blur Zoom"],
  ["wipe", "Wipe"],
  ["iris", "Iris"],
  ["flip", "Flip"],
  ["cut", "Hard Cut"],
  ["flash", "White Flash"],
  ["dip", "Dip to Black"],
  ["whip", "Whip Pan"],
  ["leak", "Light Leak"],
  ["glitch", "Digital Glitch"],
  ["push", "Push Through"],
  ...CUTS.map(([b, n]) => [b, n])
];
var transNames = ["Snap", "Quick", "Classic", "Smooth", "Dreamy"];
var graphicBases = [
  ["vignette", "Vignette Pulse"],
  ["grain", "Film Grain"],
  ["leak", "Light Leak"],
  ["letterbox", "Letterbox"],
  ["scan", "Scanlines"],
  ["brackets", "Viewfinder"],
  ["progress", "Progress Line"],
  ["particles", "Dust Particles"],
  ["grid", "Blueprint Grid"],
  ["rings", "Orbit Rings"],
  ["confetti", "Confetti Burst"],
  ["rays", "Light Rays"],
  ["bokeh", "Bokeh Lights"],
  ["rain", "Rainfall"],
  ["snow", "Snowfall"],
  ["speed", "Speed Lines"],
  ["hud", "HUD Frame"],
  ["wave", "Sound Wave"],
  ["lightdust", "Drifting Light"],
  ["paper", "Paper Texture"],
  ["counter", "Number Counter"],
  ["comparebars", "Compare Bars"],
  ["divider", "Split Divider"],
  ["filmgate", "Film Gate Border"],
  ["dustscratch", "Dust & Scratches"],
  ["flare", "Anamorphic Flare"],
  ["chromatic", "Chromatic Fringe"],
  ["bloom", "Dreamy Bloom"],
  ["haze", "Fog & Haze"],
  ["lensdirt", "Lens Dirt"],
  ["highlight", "Highlight Circle"]
];
var tones = ["Primary", "Accent", "Light", "Muted", "Bold"];
var layoutBases = [
  ["full", "Full Bleed"],
  ["title", "Title Over Footage"],
  ["badge", "Corner Badge"],
  ["compare", "Compare Cards"],
  ["kinetic", "Kinetic Text"],
  ["icons", "Process Icons"],
  ["timeline", "Timeline"],
  ["split", "Grid Windows"],
  ["subtitle", "Live Subtitles"],
  ["stat", "Big Stat"],
  ["headline", "News Headline"],
  ["quote", "Pull Quote"],
  ["list", "Numbered List"],
  ["terminal", "Code Terminal"],
  ["chart", "Bar Chart"],
  ["pip", "Picture in Picture"],
  ["lowerthird", "Name Lower Third"],
  ...PRESETS.map(([b, n]) => [b, n])
];
var mapBases = MAP_BASES;
var layoutTones = ["Teal", "Gold", "White", "Navy", "Red"];
var lookBases = [
  ["color", "Natural"],
  ["archive", "Archive Film"],
  ["bw", "Black & White"],
  ["sepia", "Sepia Print"],
  ["warm", "Golden Hour"],
  ["cold", "Winter Cold"],
  ["teal", "Teal & Orange"],
  ["vhs", "VHS Tape"],
  ["noir", "Noir"],
  ["faded", "Faded Matte"],
  ["neon", "Neon Tech"],
  ["clinical", "Clinical Clean"],
  ["newsroom", "Newsroom"],
  ["dusk", "Dusk"],
  ["matrix", "Cyber Green"],
  ["arid", "Sunny Arid Landscape"],
  ["nightcity", "Vibrant Night City"],
  ["fluoro", "Cool Fluorescent"],
  ["mediterranean", "Bright Mediterranean"],
  ["goldnight", "Golden Night Glow"],
  ["bleach", "Bleach Bypass"],
  ["crossproc", "Cross Process"],
  ["infrared", "Infrared Dream"],
  ["sunset", "Sunset Glow"],
  ["velvet", "Velvet Night"],
  ["softfocus", "Soft Focus"],
  ["pastel", "Soft Pastel"],
  ["netflix", "Modern Cinema"],
  ["desat", "Desaturated Accent"]
];
var intensities = ["Subtle", "Light", "Medium", "Strong", "Heavy"];
function build(bases, variants, prefix) {
  return bases.flatMap(([base, bname]) => variants.map((v, i) => ({ id: `${prefix}-${base}-${i}`, name: `${bname} \xB7 ${v}`, base, variant: i })));
}
var TEMPLATES = {
  layout: build(layoutBases, layoutTones, "ly"),
  map: build(mapBases, layoutTones, "ly"),
  look: build(lookBases, intensities, "lk"),
  motion: [...build(motionBases, speeds, "m"), ...MOTIONS.map(([base, name]) => ({ id: `m-${base}-2`, name, base, variant: 2 }))],
  title: titleLooks.flatMap(
    ([base, bname]) => entrances.map(([e, en], i) => ({ id: `t-${base}-${e}`, name: `${bname} \xB7 ${en}`, base: `${base}|${e}`, variant: i }))
  ),
  text: textLooks.flatMap(
    ([base, bname]) => textAnims.map(([e, en], i) => ({ id: `x-${base}-${e}`, name: `${bname} \xB7 ${en}`, base: `${base}|${e}`, variant: i }))
  ),
  transition: build(transBases, transNames, "tr"),
  graphic: build(graphicBases, tones, "g")
};
var CATEGORY_LABEL = {
  layout: "Shot layouts",
  map: "Map animations",
  look: "Film looks",
  motion: "Camera motion",
  title: "Titles",
  text: "On-screen text",
  transition: "Transitions",
  graphic: "Animated graphics"
};
var TEMPLATE_TOTAL = Object.values(TEMPLATES).reduce((n, l) => n + l.length, 0);
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.abs(h);
}
var pool = (cat) => cat === "layout" ? [...TEMPLATES.layout, ...TEMPLATES.map] : TEMPLATES[cat];
var STYLE_LABELS = {
  documentary: "Documentary",
  clean: "Clean Modern Documentary",
  vintage: "Vintage / Archival",
  cinematic: "Cinematic Emotional",
  data: "Data & Explainer",
  paper: "Paper Storytelling"
};
var STYLE_PRESETS = {
  documentary: {},
  clean: {
    look: ["color", "clinical", "teal", "netflix", "newsroom", "fluoro", "mediterranean"],
    motion: ["zoomin", "zoomout", "pushslow", "pullslow", "breathe", "diag", "dollyleft", "dollyright", "drift", "telepan", "kenburns", "rackfocus"],
    transition: ["cut", "fade", "left", "right", "wipe", "luma", "zoomin", "zoomout", "zoomthru", "diagwipe", "blur", "morph", "cornerpush", "lightsweep"],
    graphic: ["vignette", "progress", "grid", "counter", "comparebars", "divider", "particles"],
    layout: ["full", "title", "badge", "stat", "chart", "timeline", "list", "headline", "headlinebar", "terminal", "lowerthird", "minimal", "window", "sidebar", "docfull", "boxcaption", "split", "compare", "icons", "redstat", "location", "doctitle"]
  },
  vintage: {
    look: ["archive", "sepia", "bw", "vhs", "faded", "crossproc"],
    motion: ["kenburns", "kenburnsrev", "handheld", "walk", "telepan", "pushslow", "drift", "rackfocus"],
    transition: ["cut", "dip", "page", "burn", "paperwipe", "melt", "wipe", "luma", "fade", "morph", "matchcut", "smear", "softdissolve"],
    graphic: ["grain", "letterbox", "paper", "scan", "vignette", "particles", "divider", "filmgate", "dustscratch", "lensdirt", "chromatic"],
    layout: ["filmstrip", "tv", "polaroid", "polaroid2", "newspaper", "scrapbook", "postcard", "document", "evidence", "magazine", "frame", "torn", "monitor", "rec", "viewfinder", "minimal", "redaction", "stamp", "foldmap"],
    map: ["mapvintage", "mapoutline", "maphistory"]
  },
  cinematic: {
    look: ["teal", "noir", "dusk", "goldnight", "velvet", "sunset", "softfocus", "netflix", "desat", "bleach"],
    motion: ["pushslow", "pullslow", "pushultra", "pullultra", "cranepush", "cranepull", "vertigo", "drift", "float", "sway", "craneup", "cranedown", "orbitleft", "orbitright", "parallax", "telepan", "glide", "rackfocus", "reveal", "shoulder", "follow"],
    transition: ["cut", "dip", "fade", "melt", "leak", "luma", "zoomin", "zoomout", "push", "morph", "spin", "curtain", "lightsweep", "whip", "matchcut", "matchzoom", "softdissolve", "zoomimpact", "whipup", "smear"],
    graphic: ["vignette", "grain", "letterbox", "leak", "bokeh", "lightdust", "rays", "particles", "bloom", "haze", "flare", "chromatic"],
    layout: ["cinemascope", "thirds", "thirdsl", "noirbars", "bigword", "minimal", "docfull", "doctitle", "spotlight", "chapter", "frame", "quotecard", "location"]
  },
  data: {
    look: ["color", "clinical", "teal", "newsroom", "netflix", "fluoro"],
    motion: ["zoomin", "zoomout", "pushslow", "pushleft", "pushright", "dollyleft", "dollyright", "telepan", "stepzoom"],
    transition: ["cut", "fade", "wipe", "left", "right", "luma", "zoomin", "zoomout", "diagwipe", "blinds", "bars", "morph", "cornerpush", "lightsweep"],
    graphic: ["progress", "grid", "counter", "comparebars", "divider", "hud", "vignette", "scan", "highlight", "flare"],
    layout: ["chart", "timeline", "stat", "list", "icons", "headline", "terminal", "split", "compare", "headlinebar", "boxcaption", "sidebar", "listicle", "ranking", "dotsbg", "blueprint", "badge"]
  },
  paper: {
    look: ["sepia", "archive", "faded", "crossproc", "bw", "warm", "pastel"],
    motion: ["kenburns", "kenburnsrev", "pushslow", "drift", "float", "telepan", "handheld", "rackfocus"],
    transition: ["cut", "page", "burn", "melt", "dip", "morph", "paperwipe", "wipe", "fade", "luma"],
    graphic: ["paper", "grain", "vignette", "letterbox", "particles", "lightdust", "dustscratch", "lensdirt"],
    layout: ["polaroid", "polaroid2", "newspaper", "scrapbook", "postcard", "document", "torn", "stickynote", "foldmap", "redaction", "stamp", "evidence", "magazine", "frame", "ticket", "minimal", "profile", "window", "chapter", "quotecard", "listicle"],
    map: ["mapvintage", "maplabel", "maphistory", "mapoutline"]
  }
};
var SCENE_KINDS = [
  ["interview", ["interview", "says", "tells", "explains", "speaks", "recalls", "according to him", "according to her", "testifies"]],
  ["data", ["data", "statistics", "percent", "numbers", "growth", "chart", "revenue", "survey", "record", "per cent"]],
  ["comparison", ["versus", " vs ", "compared", "difference", "instead", "while one", "on the other hand", "both sides"]],
  ["action", ["chase", "explosion", "battle", "crash", "race", "attack", "escape", "combat", "stormed"]],
  ["historical", ["history", "ancient", "empire", "century", "war", "dynasty", "revolution", "medieval", "the past", "1800", "1900"]],
  ["map", ["map", "border", "territory", "country", "route", "region", "geography", "island", "province"]],
  ["nature", ["forest", "ocean", "mountain", "river", "wildlife", "jungle", "desert", "weather", "rain", "storm", "wilderness"]],
  ["emotional", ["tears", "love", "loss", "died", "remember", "childhood", "hope", "alone", "goodbye", "memory"]]
];
function detectSceneKind(hints) {
  const hay = hints.toLowerCase();
  for (const [kind, words] of SCENE_KINDS) if (words.some((w) => hay.includes(w))) return kind;
  return null;
}
var MAP_BASE_NAMES = ["maphighlight", "maproute", "mapflight", "mapzoom", "mappin", "mappulse", "maparrows", "mapglobe", "mapdots", "mapcompare", "mapvintage", "mapnight", "mapoutline", "maplabel", "mapradar", "maptopo", "mapweather", "maphistory", "mapheat"];
var KIND_FAMILIES = {
  interview: { layout: ["lowerthird", "quote", "profile", "pip", "boxcaption"], motion: ["pushslow", "telepan", "drift", "breathe", "rackfocus"], text: ["lower", "quote", "kicker"], title: ["serif", "mono"] },
  data: { layout: ["chart", "stat", "timeline", "icons", "list", "terminal", "ranking", "listicle", "dotsbg"], graphic: ["counter", "comparebars", "progress", "grid", "hud"], motion: ["stepzoom", "pushleft", "pushright", "zoomin"], transition: ["cornerpush", "lightsweep", "morph", "wipe"] },
  comparison: { layout: ["compare", "split", "beforeafter", "duo", "triptych", "monitor", "chart"], graphic: ["comparebars", "divider"], transition: ["left", "right", "wipe", "blinds", "bars", "morph"] },
  action: { motion: ["crashzoom", "snapzoom", "quake", "whipin", "rushforward", "speedramp", "tracking", "whiptilt"], transition: ["whip", "shakecut", "flashcut", "glitch", "push", "left", "slide"], look: ["bleach", "nightcity", "teal"] },
  historical: { look: ["archive", "bw", "sepia", "faded", "vhs"], motion: ["kenburns", "kenburnsrev", "telepan", "pushslow"], graphic: ["paper", "grain", "letterbox", "dustscratch", "filmgate", "lensdirt"], transition: ["page", "burn", "dip", "paperwipe"], layout: ["newspaper", "document", "filmstrip", "timeline", "evidence", "magazine", "monitor", "tv", "torn", "redaction"] },
  map: { layout: MAP_BASE_NAMES, motion: ["zoomin", "pushslow", "reveal", "dronepush"] },
  nature: { look: ["arid", "cold", "dusk", "warm", "mediterranean", "softfocus"], motion: ["aerialorbit", "dronepush", "craneup", "rise", "pullslow", "topdown"], graphic: ["rays", "lightdust", "rain", "snow", "bokeh", "haze"] },
  emotional: { look: ["softfocus", "desat", "velvet", "dusk", "sunset", "pastel"], motion: ["pushslow", "pushultra", "pullultra", "drift", "float", "breathe"], graphic: ["lightdust", "bokeh", "vignette", "bloom", "haze", "chromatic"], text: ["quote", "big", "hand"], transition: ["melt", "dip", "fade", "leak", "morph", "softdissolve", "matchcut"] }
};
var MOODS = [
  ["serious", ["serious", "harsh", "grim", "brutal", "tragic", "poverty", "struggle", "prison", "death", "war"]],
  ["tense", ["tense", "chase", "danger", "threat", "fear", "escape", "countdown", "warning", "urgency"]],
  ["mysterious", ["mystery", "unknown", "secret", "hidden", "vanished", "strange", "unsolved", "mysterious"]],
  ["calm", ["calm", "quiet", "peaceful", "gentle", "serene", "soft morning", "stillness"]],
  ["inspiring", ["inspire", "dream", "achieve", "success", "hope", "rise", "triumph", "victory", "courage", "vision"]],
  ["joyful", ["celebrate", "joy", "happy", "festival", "party", "laugh", "birthday", "win", "smile"]]
];
function detectMood(hints) {
  const hay = hints.toLowerCase();
  for (const [mood, words] of MOODS) if (words.some((w) => hay.includes(w))) return mood;
  return null;
}
var MOOD_LOOKS = {
  serious: ["noir", "bw", "bleach", "desat", "cold"],
  inspiring: ["warm", "sunset", "goldnight", "mediterranean", "netflix"],
  tense: ["noir", "nightcity", "matrix", "cold", "bleach"],
  calm: ["softfocus", "pastel", "dusk", "faded", "clinical"],
  mysterious: ["noir", "matrix", "velvet", "dusk", "infrared"],
  joyful: ["sunset", "mediterranean", "pastel", "neon", "crossproc"]
};
var MOOD_MOTION = {
  serious: ["telepan", "pushslow", "backdolly"],
  tense: ["crashzoom", "quake", "tracking", "whipin"],
  mysterious: ["vertigo", "spiralin", "dutch"],
  calm: ["drift", "float", "breathe", "pushslow"],
  inspiring: ["craneup", "rise", "aerialorbit"],
  joyful: ["orbitleft", "orbitright", "sway"]
};
var MINIMAL_G = /* @__PURE__ */ new Set(["vignette", "grain", "progress", "letterbox", "paper", "divider", "counter", "comparebars", "filmgate", "dustscratch", "lensdirt", "haze"]);
var baseKey = (cat, t) => cat === "title" || cat === "text" ? t.base.split("|")[0] : t.base;
var TAGS = {
  look: {
    archive: ["history", "past", "war", "king", "queen", "emperor", "empire", "century", "ancient", "medieval", "revolution", "dynasty", "vintage", "1900", "1800"],
    bw: ["war", "history", "document", "army", "1940", "1930"],
    sepia: ["old", "vintage", "pioneer", "antique", "1800s"],
    warm: ["summer", "sun", "desert", "beach", "harvest", "golden"],
    cold: ["winter", "snow", "ice", "frozen", "arctic", "glacier"],
    teal: ["tech", "startup", "modern", "office", "software"],
    noir: ["crime", "mystery", "detective", "shadow", "murder"],
    neon: ["cyber", "nightlife", "arcade", "synth", "esports"],
    clinical: ["health", "medicine", "hospital", "doctor", "body", "science", "lab"],
    newsroom: ["news", "politics", "election", "government", "breaking"],
    dusk: ["evening", "sunset", "dusk", "travel", "vacation"],
    matrix: ["hacker", "code", "cyber", "matrix"],
    arid: ["desert", "sand", "sahara", "drought", "camel"],
    nightcity: ["night", "skyline", "downtown", "metropolis"],
    goldnight: ["luxury", "gala", "awards", "golden"],
    bleach: ["battle", "combat", "soldier", "frontline", "operation"],
    crossproc: ["retro", "punk", "indie", "band", "album"],
    infrared: ["dream", "fantasy", "surreal", "alien", "imagination"],
    sunset: ["sunset", "romance", "golden hour", "honeymoon"],
    velvet: ["premiere", "elegant", "ceremony", "gala"],
    softfocus: ["memory", "love", "wedding", "childhood", "nostalgia"],
    pastel: ["soft", "gentle", "calm", "spring", "innocent"],
    netflix: ["streaming", "series", "modern", "episode", "prestige"],
    desat: ["emotional", "loss", "grief", "serious", "memory", "aftermath"]
  },
  transition: {
    melt: ["calm", "dream", "quiet", "sleep", "soft"],
    shakecut: ["explosion", "crash", "impact", "fight", "battle", "punch", "earthquake"],
    lightsweep: ["reveal", "shine", "announce", "grand", "premiere"],
    colorflash: ["party", "celebration", "festival", "energy", "pop"],
    cornerpush: ["reveal", "modern", "unveil"],
    prism: ["tech", "futuristic", "magic"],
    page: ["paper", "history", "book", "document", "letter", "manuscript"],
    curtain: ["stage", "theater", "show", "begin", "reveal"],
    burn: ["old", "film", "vintage", "archive"],
    chroma: ["glitch", "neon", "tech"],
    whip: ["action", "fast", "chase", "race"],
    dip: ["twist", "dark", "reveal"],
    morph: ["change", "transform", "evolve", "become", "compare"],
    paperwipe: ["paper", "letter", "book", "history", "manuscript"],
    matchcut: ["match", "continue", "seamless", "same"],
    matchzoom: ["zoom", "detail", "continue", "close"],
    whipup: ["action", "fast", "energy", "rise"],
    softdissolve: ["calm", "soft", "slow", "memory", "gentle"],
    zoomimpact: ["impact", "shock", "reveal", "important", "sudden"],
    smear: ["fast", "blur", "rush", "motion", "speed"]
  },
  graphic: {
    confetti: ["celebrate", "win", "party", "birthday", "festival", "award", "victory", "champion"],
    rays: ["sky", "sun", "heaven", "forest", "hope", "nature"],
    bokeh: ["night", "city lights", "party", "dream", "evening"],
    rain: ["rain", "storm", "monsoon", "flood", "wet", "weather"],
    snow: ["snow", "winter", "blizzard", "frost"],
    speed: ["race", "fast", "chase", "run", "car"],
    hud: ["space", "mission", "rocket", "military", "data", "satellite"],
    wave: ["music", "audio", "sound", "song", "beat", "voice"],
    lightdust: ["calm", "night", "dream", "stars", "evening", "space"],
    paper: ["history", "old", "document", "archive", "letter", "vintage", "manuscript", "book"],
    counter: ["number", "count", "statistic", "growth", "record", "record-breaking"],
    comparebars: ["versus", "compared", "difference", "percent", "share"],
    divider: ["split", "versus", "two sides", "divide"],
    filmgate: ["film", "movie", "archive", "vintage", "cinema", "old"],
    dustscratch: ["old", "archive", "vintage", "dust", "scratch", "history"],
    flare: ["shiny", "glamour", "stage", "award", "spotlight", "concert", "hollywood"],
    chromatic: ["dream", "memory", "nostalgia", "wrong", "glitch"],
    bloom: ["dream", "soft", "romantic", "wedding", "hope", "angel"],
    haze: ["fog", "mist", "morning", "mountain", "valley", "smoke", "jungle"],
    lensdirt: ["camera", "lens", "old", "film", "vintage"],
    highlight: ["important", "point", "key", "notice", "mark", "this", "highlight"]
  },
  motion: {
    whiptilt: ["fast", "action", "energy"],
    handheld: ["documentary", "real", "raw", "street"],
    pushslow: ["calm", "cinematic", "slow"],
    pushultra: ["calm", "slow", "serious", "memorial", "emotional"],
    pullultra: ["reveal", "landscape", "wide", "environment"],
    cranepush: ["grand", "building", "rise", "tall", "reveal"],
    cranepull: ["goodbye", "leave", "end", "reveal"],
    shoulder: ["follow", "real", "documentary", "street", "walk"],
    follow: ["follow", "chase", "walk", "journey", "movement"],
    kenburns: ["history", "photo", "archive", "remember"],
    vertigo: ["dramatic", "twist", "shock"],
    tracking: ["follow", "chase", "movement"],
    telepan: ["calm", "observe", "watch"],
    rackfocus: ["focus", "reveal", "detail", "notice"]
  },
  text: {
    frost: ["tech", "modern", "clean", "science"],
    flap: ["airport", "board", "numbers", "departure", "retro"],
    hand: ["personal", "diary", "note", "recipe", "casual", "hand"],
    glitch: ["glitch", "tension", "mystery", "hacker", "error"],
    underline: ["modern", "clean", "statement", "reveal", "underline"]
  },
  layout: {
    stickynote: ["note", "reminder", "idea", "tip", "todo", "sticky"],
    foldmap: ["map", "journey", "unfold", "route", "expedition"],
    redaction: ["secret", "document", "censored", "classified", "evidence", "file"]
  },
  map: {
    maptopo: ["terrain", "mountain", "elevation", "topography", "geography", "relief"],
    mapweather: ["weather", "climate", "storm", "temperature", "season", "monsoon"],
    maphistory: ["border", "history", "empire", "treaty", "territory", "annexed"],
    mapheat: ["heat", "hotspot", "outbreak", "spread", "density", "population", "activity", "demand"]
  }
};
var FLASHY = {
  graphic: /* @__PURE__ */ new Set(["glitch", "confetti", "speed", "hud", "flap", "flare", "chromatic"]),
  transition: /* @__PURE__ */ new Set(["shakecut", "colorflash", "glitch", "flashcut", "prism", "whip", "spin", "zoomimpact", "whipup", "smear"]),
  motion: /* @__PURE__ */ new Set(["quake", "crashzoom", "punch", "whipin", "whiptilt", "snapzoom"]),
  look: /* @__PURE__ */ new Set(["neon", "matrix", "infrared", "vhs"])
};
var jitter = /* @__PURE__ */ new Map();
var jitterOf = (t) => {
  let j = jitter.get(t.id);
  if (j === void 0) {
    j = hash(`${t.id}`) % 10;
    jitter.set(t.id, j);
  }
  return j;
};
function scorer(cat, hay, ctx) {
  const kind = detectSceneKind(hay);
  const mood = detectMood(hay);
  const heavy = hay.trim() ? hay.trim().split(/\s+/).length > 80 : false;
  const short = ctx.seconds != null && ctx.seconds <= 5;
  const style = ctx.style && ctx.style !== "auto" ? ctx.style : null;
  const preset = style && style !== "documentary" ? STYLE_PRESETS[style] : void 0;
  const tags = TAGS[cat];
  const flashy = FLASHY[cat];
  return (t) => {
    let s = jitterOf(t);
    const kw = tags?.[t.base];
    if (kw) {
      for (const w of kw) if (hay.includes(w)) {
        s += 10;
        break;
      }
    }
    const bk = baseKey(cat, t);
    if (kind) {
      const kf = KIND_FAMILIES[kind]?.[cat];
      if (kf?.includes(bk)) s += 14;
    }
    if (mood) {
      if (cat === "look" && MOOD_LOOKS[mood]?.includes(t.base)) s += 6;
      if (cat === "motion" && MOOD_MOTION[mood]?.includes(t.base)) s += 5;
    }
    if (preset) {
      const pf = preset[cat];
      if (pf?.length) {
        if (pf.includes(bk)) s += 8;
        else return -1e9;
      }
    } else if (style === "documentary" && flashy?.has(t.base)) return -1e9;
    if (ctx.favorites?.includes(t.base)) s += 25;
    const strength = ctx.strength ?? "medium";
    if (strength === "subtle") s += (2 - t.variant) * 10;
    else if (strength === "strong") s += (t.variant - 2) * 10;
    if (short && flashy?.has(t.base)) s -= 30;
    if (heavy && cat === "graphic" && !MINIMAL_G.has(t.base)) s -= 12;
    return s;
  };
}
function ranked(cat, hay, ctx) {
  const score = scorer(cat, hay, ctx);
  return TEMPLATES[cat].map((t) => ({ t, s: score(t) })).sort((a, b) => b.s - a.s || hash(a.t.id) - hash(b.t.id));
}
function pickForScene(cat, seed, scene) {
  void seed;
  const ctx = typeof scene === "string" ? { hints: scene } : scene;
  const list = TEMPLATES[cat];
  const hay = (ctx.hints ?? "").toLowerCase();
  if (!hay) return list[hash(`${cat}:${seed}`) % list.length];
  const secKey = ctx.seconds != null ? ctx.seconds <= 5 ? "s" : "l" : "";
  const cacheKey = `${cat}|${ctx.style ?? "auto"}|${ctx.strength ?? "medium"}|${secKey}|${ctx.favorites?.join(",") ?? ""}|${hay}`;
  const cached = scoreCache.get(cacheKey);
  if (cached) return cached;
  const best = ranked(cat, hay, ctx)[0].t ?? list[0];
  if (scoreCache.size > 800) scoreCache.clear();
  scoreCache.set(cacheKey, best);
  return best;
}
var scoreCache = /* @__PURE__ */ new Map();
function topPicks(cat, seed, scene = {}, n = 3) {
  const list = TEMPLATES[cat];
  const hay = (scene.hints ?? "").toLowerCase();
  const out = [];
  const used = /* @__PURE__ */ new Set();
  const push = (t) => {
    if (!used.has(t.base)) {
      used.add(t.base);
      out.push(t);
    }
  };
  if (!hay) {
    const start = hash(`${cat}:${seed}`) % list.length;
    for (let i = 0; i < list.length && out.length < n; i++) push(list[(start + i) % list.length]);
    return out;
  }
  for (const { t } of ranked(cat, hay, scene)) {
    push(t);
    if (out.length >= n) break;
  }
  return out;
}
function resolve(cat, choice, seed, scene) {
  const list = TEMPLATES[cat];
  const found = choice && choice !== "auto" ? pool(cat).find((t) => t.id === choice) : void 0;
  if (found) return found;
  if (scene?.hints) return pickForScene(cat, seed, scene);
  return list[hash(`${cat}:${seed}`) % list.length];
}
function byBase(cat, idOrBase, seed, fallbackBase, scene) {
  const list = pool(cat);
  const exact = idOrBase ? list.find((t) => t.id === idOrBase) : void 0;
  if (exact) return exact;
  const base = idOrBase && list.some((t) => t.base === idOrBase) ? idOrBase : fallbackBase;
  const options = list.filter((t) => t.base === base);
  if (!options.length) return scene?.hints ? pickForScene(cat, seed, scene) : list[0];
  return options[hash(seed) % options.length] ?? list[0];
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  CATEGORY_LABEL,
  STYLE_LABELS,
  STYLE_PRESETS,
  TEMPLATES,
  TEMPLATE_TOTAL,
  byBase,
  detectMood,
  detectSceneKind,
  hash,
  pickForScene,
  resolve,
  topPicks
});
