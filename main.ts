// Eight Arms, One Ramen Pot — make.fun entry.
// A dependency-free TypeScript rasteriser: it draws one square
// illustration of a focused octopus chef running a busy ramen
// kitchen and writes it as a 1024x1024 PNG to /output/entry.png.
// Deterministic, no network, no image assets: every shape below is
// procedural. Rendered at 2x and box-downsampled for clean edges.
//
// The storytelling core is that all eight arms are doing a different
// job at the same moment: lifting a noodle strainer, ladling the big
// pot, chopping scallions, sprinkling garnish, raising noodles with
// chopsticks, serving a bowl across the counter, pouring broth from
// a kettle, and fanning the steam. Warm lantern light, rising steam
// and two waiting customers sell the bustling counter. No text.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { deflateSync } from "node:zlib";

const W = 1024;
const S = 2; // supersample factor
const RW = W * S;
const buf = new Uint8ClampedArray(RW * RW * 4);

type RGB = [number, number, number];
const hex = (h: string): RGB => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

// palette
const INK = hex("#46200f");
const WALL_TOP = hex("#3a2418");
const WALL_BOT = hex("#6b3a1e");
const WOOD = hex("#8a5527");
const WOOD_D = hex("#5e3717");
const WOOD_L = hex("#b07a3e");
const CORAL = hex("#e8643c");
const CORAL_L = hex("#f58a5c");
const CORAL_D = hex("#c74a28");
const CREAM = hex("#fff3df");
const NAVY = hex("#1d3a5f");
const INDIGO = hex("#274b73");
const RED = hex("#c93a2e");
const BROTH = hex("#e8a33d");
const BROTH_L = hex("#f7c65c");
const NOODLE = hex("#f6d67c");
const GREEN = hex("#4d9b47");
const GREEN_D = hex("#2f6e33");
const STEEL = hex("#9aa7b4");
const STEEL_D = hex("#5d6a78");
const LANTERN = hex("#ffb84d");
const LANTERN_L = hex("#ffd98a");

// deterministic rng for texture speckle
let seed = 20261226;
const rnd = (): number => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};

function blend(x: number, y: number, c: RGB, a: number): void {
  if (x < 0 || y < 0 || x >= RW || y >= RW || a <= 0) return;
  const i = (y * RW + x) * 4;
  const ia = 1 - a;
  buf[i] = buf[i] * ia + c[0] * a;
  buf[i + 1] = buf[i + 1] * ia + c[1] * a;
  buf[i + 2] = buf[i + 2] * ia + c[2] * a;
  buf[i + 3] = 255;
}

// all drawing coordinates are in 1024-space; scaled internally
function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a = 1): void {
  const x0 = Math.floor((cx - rx) * S), x1 = Math.ceil((cx + rx) * S);
  const y0 = Math.floor((cy - ry) * S), y1 = Math.ceil((cy + ry) * S);
  for (let y = y0; y <= y1; y++) {
    const dy = (y / S - cy) / ry;
    for (let x = x0; x <= x1; x++) {
      const dx = (x / S - cx) / rx;
      if (dx * dx + dy * dy <= 1) blend(x, y, c, a);
    }
  }
}
const circle = (cx: number, cy: number, r: number, c: RGB, a = 1): void =>
  ellipse(cx, cy, r, r, c, a);

function rect(x: number, y: number, w: number, h: number, c: RGB, a = 1): void {
  const x0 = Math.round(x * S), x1 = Math.round((x + w) * S);
  const y0 = Math.round(y * S), y1 = Math.round((y + h) * S);
  for (let yy = y0; yy < y1; yy++)
    for (let xx = x0; xx < x1; xx++) blend(xx, yy, c, a);
}

function poly(pts: [number, number][], c: RGB, a = 1): void {
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const x0 = Math.floor(minX * S), x1 = Math.ceil(maxX * S);
  const y0 = Math.floor(minY * S), y1 = Math.ceil(maxY * S);
  for (let y = y0; y <= y1; y++) {
    const py = y / S;
    for (let x = x0; x <= x1; x++) {
      const px = x / S;
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi)
          inside = !inside;
      }
      if (inside) blend(x, y, c, a);
    }
  }
}

// thick stroke along a sampled path, width interpolated w0 -> w1
function stroke(
  pts: [number, number][], w0: number, w1: number, c: RGB, a = 1,
): void {
  let total = 0;
  const lens: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    lens.push(total);
  }
  const step = 2.2;
  for (let d = 0; d <= total; d += step) {
    let i = 1;
    while (i < lens.length - 1 && lens[i] < d) i++;
    const seg = lens[i] - lens[i - 1] || 1;
    const t = (d - lens[i - 1]) / seg;
    const x = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t;
    const y = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t;
    const r = (w0 + (w1 - w0) * (total ? d / total : 0)) / 2;
    circle(x, y, r, c, a);
  }
}
const line = (x1: number, y1: number, x2: number, y2: number, w: number, c: RGB, a = 1): void =>
  stroke([[x1, y1], [x2, y2]], w, w, c, a);

function bez(
  p0: [number, number], p1: [number, number], p2: [number, number], p3: [number, number],
  n = 40,
): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    pts.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return pts;
}
function arcPts(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n = 40): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return pts;
}

// soft radial glow
function glow(cx: number, cy: number, r: number, c: RGB, aMax: number): void {
  const x0 = Math.floor((cx - r) * S), x1 = Math.ceil((cx + r) * S);
  const y0 = Math.floor((cy - r) * S), y1 = Math.ceil((cy + r) * S);
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x / S - cx, y / S - cy) / r;
      if (d < 1) blend(x, y, c, aMax * (1 - d) * (1 - d));
    }
}

// steam curl: a rising wavy translucent ribbon
function steam(cx: number, cy: number, h: number, sway: number, a = 0.5): void {
  const pts = bez(
    [cx, cy], [cx + sway, cy - h * 0.35], [cx - sway, cy - h * 0.7], [cx + sway * 0.6, cy - h], 36,
  );
  stroke(pts, 28, 11, hex("#fff6e8"), a * 0.13);
  stroke(pts, 14, 5, hex("#fff6e8"), a * 0.21);
  stroke(pts, 6, 2.6, hex("#ffffff"), a * 0.26);
}

// ---------- background: warm kitchen ----------
for (let y = 0; y < RW; y++) {
  const t = y / RW;
  const c = mix(WALL_TOP, WALL_BOT, Math.pow(t, 0.8));
  for (let x = 0; x < RW; x++) {
    const i = (y * RW + x) * 4;
    buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = 255;
  }
}
// wall planks
for (let x = 64; x < W; x += 86) rect(x, 0, 3, 800, hex("#000000"), 0.14);
// top beam
rect(0, 0, W, 44, WOOD_D);
rect(0, 44, W, 8, WOOD_L, 0.7);

// shelves with jars and stacked bowls (left + right, behind arms)
function shelf(x: number, y: number, w: number): void {
  rect(x, y, w, 12, WOOD_D);
  rect(x, y, w, 4, WOOD_L, 0.8);
}
function jar(x: number, y: number, w: number, h: number, c: RGB): void {
  poly([[x, y], [x + w, y], [x + w - 4, y - h], [x + 4, y - h]], INK);
  poly([[x + 3, y - 3], [x + w - 3, y - 3], [x + w - 7, y - h + 3], [x + 7, y - h + 3]], c);
  rect(x + 6, y - h - 10, w - 12, 12, WOOD_D);
  ellipse(x + w / 2, y - h * 0.45, w * 0.26, h * 0.2, CREAM, 0.85);
}
shelf(28, 236, 250);
jar(44, 236, 52, 74, hex("#b5542c"));
jar(108, 236, 44, 58, hex("#7d9b4a"));
jar(164, 236, 56, 82, hex("#c98a2d"));
// stacked bowls on left shelf
for (let i = 0; i < 3; i++) {
  ellipse(252, 222 - i * 20, 34, 13, INK);
  ellipse(252, 220 - i * 20, 31, 11, i % 2 ? CREAM : INDIGO);
}
shelf(746, 236, 250);
jar(762, 236, 50, 70, hex("#8a4a6b"));
jar(826, 236, 58, 86, hex("#3f7d7a"));
jar(896, 236, 46, 60, hex("#b5542c"));
// hanging utensils right
line(958, 52, 958, 120, 5, STEEL_D);
ellipse(958, 142, 17, 24, INK); ellipse(958, 140, 14, 21, STEEL);
line(66, 52, 66, 112, 5, STEEL_D);
circle(66, 132, 20, INK); circle(66, 130, 17, STEEL);

// paper lanterns with warm halos
function lantern(cx: number, cy: number, r: number): void {
  glow(cx, cy, r * 3.4, LANTERN, 0.34);
  line(cx, 44, cx, cy - r, 4, INK);
  ellipse(cx, cy, r * 0.82, r, INK);
  ellipse(cx, cy, r * 0.82 - 4, r - 4, LANTERN);
  ellipse(cx, cy, r * 0.5, r - 6, LANTERN_L, 0.85);
  for (const f of [-0.62, -0.3, 0, 0.3, 0.62])
    stroke(arcPts(cx, cy + f * r, r * 0.82 * Math.sqrt(1 - f * f), 7, 0, Math.PI), 3, 3, hex("#d9822b"), 0.8);
  rect(cx - 14, cy - r - 8, 28, 12, WOOD_D);
  rect(cx - 14, cy + r - 4, 28, 12, WOOD_D);
  // plain red ring mark on the lantern (no text, no face-like mark)
  stroke(arcPts(cx, cy, 12, 12, 0, Math.PI * 2), 5, 5, RED, 0.9);
}
lantern(150, 128, 52);
lantern(512, 108, 58);
lantern(874, 128, 52);

// wooden menu plaques with a bowl mark (no text) + warm halo behind chef
for (const px of [322, 702]) {
  line(px, 44, px, 84, 4, INK);
  poly([[px - 44, 84], [px + 44, 84], [px + 44, 158], [px - 44, 158]], INK);
  poly([[px - 39, 89], [px + 39, 89], [px + 39, 153], [px - 39, 153]], hex("#7a4a24"));
  stroke(arcPts(px, 112, 22, 14, 0.12 * Math.PI, 0.88 * Math.PI), 6, 6, CREAM);
  line(px - 24, 110, px + 24, 110, 6, CREAM);
  steam(px - 8, 100, 16, 4, 0.9);
  steam(px + 10, 100, 20, -4, 0.9);
}
glow(512, 480, 430, LANTERN, 0.15);

// ---------- counter ----------
rect(0, 800, W, 224, WOOD);
rect(0, 800, W, 26, WOOD_L);
rect(0, 826, W, 8, WOOD_D);
for (let x = 90; x < W; x += 150) rect(x, 846, 5, 178, WOOD_D, 0.55);
for (let i = 0; i < 260; i++)
  rect(rnd() * W, 812 + rnd() * 200, 8 + rnd() * 26, 2.5, WOOD_D, 0.16);

// ---------- big stock pot (left, on the counter) ----------
function bigPot(cx: number, cy: number): void {
  glow(cx, cy - 60, 210, BROTH_L, 0.3);
  // burner flames
  for (let i = -3; i <= 3; i++) {
    const fx = cx + i * 34;
    poly([[fx - 13, cy + 96], [fx + 13, cy + 96], [fx, cy + 58]], hex("#e86a2a"));
    poly([[fx - 7, cy + 96], [fx + 7, cy + 96], [fx, cy + 72]], hex("#ffc94d"));
  }
  rect(cx - 140, cy + 92, 280, 16, STEEL_D);
  // body
  poly([[cx - 138, cy - 58], [cx + 138, cy - 58], [cx + 118, cy + 94], [cx - 118, cy + 94]], INK);
  poly([[cx - 130, cy - 54], [cx + 130, cy - 54], [cx + 111, cy + 88], [cx - 111, cy + 88]], STEEL);
  poly([[cx - 130, cy - 54], [cx - 62, cy - 54], [cx - 72, cy + 88], [cx - 111, cy + 88]], hex("#c3cedb"), 0.8);
  // handles
  stroke(arcPts(cx - 138, cy - 20, 26, 34, Math.PI * 0.5, Math.PI * 1.5), 11, 11, STEEL_D);
  stroke(arcPts(cx + 138, cy - 20, 26, 34, -Math.PI * 0.5, Math.PI * 0.5), 11, 11, STEEL_D);
  // broth surface
  ellipse(cx, cy - 58, 138, 34, INK);
  ellipse(cx, cy - 60, 130, 30, BROTH);
  ellipse(cx - 34, cy - 66, 62, 17, BROTH_L, 0.9);
  for (let i = 0; i < 9; i++) {
    const bx = cx - 100 + rnd() * 200, by = cy - 76 + rnd() * 30;
    circle(bx, by, 5 + rnd() * 8, BROTH_L, 0.75);
    circle(bx - 2, by - 2, 2.5, CREAM, 0.8);
  }
  // scallion flecks + chilli oil dots
  for (let i = 0; i < 16; i++)
    circle(cx - 110 + rnd() * 220, cy - 80 + rnd() * 38, 3.4, i % 3 ? GREEN : RED, 0.9);
}
bigPot(205, 700);

// ---------- ramen bowl ----------
function bowl(cx: number, cy: number, w: number, cBody: RGB, withSteam = true): void {
  const h = w * 0.42;
  if (withSteam) { steam(cx - w * 0.18, cy - 14, 74, 13, 0.55); steam(cx + w * 0.16, cy - 14, 92, -15, 0.5); }
  // foot + body (lower half-ellipse)
  rect(cx - w * 0.2, cy + h - 4, w * 0.4, 12, INK);
  const pts: [number, number][] = [];
  for (let i = 0; i <= 30; i++) {
    const a = (i / 30) * Math.PI;
    pts.push([cx + Math.cos(a) * w * 0.5, cy + Math.sin(a) * h]);
  }
  poly(pts, INK);
  const pts2: [number, number][] = [];
  for (let i = 0; i <= 30; i++) {
    const a = (i / 30) * Math.PI;
    pts2.push([cx + Math.cos(a) * (w * 0.5 - 5), cy + 3 + Math.sin(a) * (h - 6)]);
  }
  poly(pts2, cBody);
  // stripe + dots on the body
  stroke(arcPts(cx, cy + 4, w * 0.42, h * 0.62, 0.12 * Math.PI, 0.88 * Math.PI), 7, 7, CREAM, 0.9);
  // rim + broth
  ellipse(cx, cy, w * 0.5, w * 0.14, INK);
  ellipse(cx, cy - 2, w * 0.5 - 5, w * 0.14 - 4, CREAM);
  ellipse(cx, cy - 2, w * 0.42, w * 0.105, BROTH);
  ellipse(cx - w * 0.1, cy - 5, w * 0.24, w * 0.055, BROTH_L, 0.9);
  // noodle squiggles
  for (let r = 0; r < 3; r++) {
    const yy = cy - 8 + r * 8;
    const sq: [number, number][] = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      sq.push([cx - w * 0.34 + t * w * 0.68, yy + Math.sin(t * Math.PI * 6 + r) * 3.4]);
    }
    stroke(sq, 4.6, 4.6, NOODLE);
  }
  // toppings: egg half, narutomaki, greens
  ellipse(cx + w * 0.24, cy - 8, 17, 11, CREAM);
  circle(cx + w * 0.24, cy - 9, 7, hex("#f2a03d"));
  circle(cx - w * 0.26, cy - 6, 11, CREAM);
  stroke(arcPts(cx - w * 0.26, cy - 6, 6.5, 6.5, 0, Math.PI * 1.7), 3.4, 3.4, hex("#ef7d9b"));
  for (let i = 0; i < 7; i++)
    circle(cx - w * 0.12 + rnd() * w * 0.24, cy - 12 + rnd() * 12, 3.2, GREEN);
}

// (the counter row of bowls + chopping board is drawn later, in the
// foreground over the apron base — see after the octopus)

// ---------- the eight arms (drawn before the body so roots tuck in) ----------
function arm(
  root: [number, number], c1: [number, number], c2: [number, number], tip: [number, number],
  wRoot = 56, wTip = 27,
): [number, number][] {
  const pts = bez(root, c1, c2, tip, 44);
  stroke(pts, wRoot + 11, wTip + 11, INK);
  stroke(pts, wRoot, wTip, CORAL);
  // lighter top side
  const hi = pts.map(([x, y]): [number, number] => [x - 4, y - 9]);
  stroke(hi, wRoot * 0.45, wTip * 0.45, CORAL_L, 0.75);
  // suckers along the underside
  for (let i = 5; i < pts.length - 3; i += 4) {
    const t = i / pts.length;
    const r = 7.5 - t * 3.4;
    circle(pts[i][0] + 5, pts[i][1] + 12 - t * 5, r, hex("#ffd9b8"), 0.95);
    circle(pts[i][0] + 5, pts[i][1] + 12 - t * 5, r * 0.45, CORAL_D, 0.8);
  }
  return pts;
}

// L1: lifting the noodle strainer high over the pot
arm([380, 460], [298, 372], [252, 348], [238, 318]);
// L2: ladling the big pot
arm([366, 555], [298, 552], [260, 592], [238, 630]);
// L3: chopping scallions (knife in tip)
arm([372, 645], [318, 700], [340, 742], [372, 766]);
// L4: sprinkling garnish over the centre bowl (redrawn over the
// apron after the body, below, so this arm stays readable)
arm([402, 725], [428, 678], [482, 688], [512, 714]);
// R1: chopsticks raising noodles from the right bowl (arcs above the kettle)
arm([650, 445], [740, 392], [806, 452], [814, 544]);
// R2: serving a bowl across the counter
arm([658, 545], [752, 492], [824, 480], [868, 492]);
// R3: pouring broth from the kettle
arm([652, 645], [706, 630], [722, 610], [730, 592]);
// R4: fanning the steam with a round fan (dips behind the counter bowls)
arm([622, 725], [702, 762], [804, 758], [876, 688]);

// ----- props at the arm tips -----
// L1 strainer basket + dangling noodles into the pot
(function strainer(): void {
  const cx = 205, cy = 330;
  line(238, 318, cx + 44, cy + 6, 10, WOOD_D); // handle to arm tip
  // noodle curtain first (behind basket rim)
  for (let i = 0; i < 15; i++) {
    const nx = cx - 52 + i * 7.4;
    const len = 150 + Math.sin(i * 1.7) * 34 + rnd() * 22;
    const pts: [number, number][] = [];
    for (let k = 0; k <= 16; k++) {
      const t = k / 16;
      pts.push([nx + Math.sin(t * 9 + i) * 4.5, cy + 26 + t * len]);
    }
    stroke(pts, 4.6, 4.6, NOODLE);
  }
  // basket
  poly([[cx - 66, cy], [cx + 66, cy], [cx + 44, cy + 52], [cx - 44, cy + 52]], INK);
  poly([[cx - 60, cy + 3], [cx + 60, cy + 3], [cx + 40, cy + 47], [cx - 40, cy + 47]], STEEL);
  for (let i = -4; i <= 4; i++) line(cx + i * 14, cy + 5, cx + i * 9.5, cy + 45, 2.6, STEEL_D, 0.85);
  for (let i = 1; i <= 3; i++) line(cx - 58 + i * 4, cy + i * 13, cx + 58 - i * 4, cy + i * 13, 2.6, STEEL_D, 0.85);
  ellipse(cx, cy, 66, 15, INK);
  ellipse(cx, cy - 2, 60, 12, NOODLE);
  for (let i = 0; i < 5; i++)
    stroke(arcPts(cx - 36 + i * 18, cy - 4, 11, 6, Math.PI, Math.PI * 2), 4.4, 4.4, hex("#ffe9a8"));
  steam(cx - 30, cy - 22, 84, 16, 0.6);
  steam(cx + 34, cy - 22, 104, -18, 0.55);
  // flying droplets
  for (let i = 0; i < 10; i++)
    circle(cx - 90 + rnd() * 180, cy + 40 + rnd() * 150, 3 + rnd() * 3, hex("#bfe6f2"), 0.9);
})();

// L2 ladle in the pot
(function ladle(): void {
  line(238, 630, 196, 676, 11, WOOD_D);
  ellipse(188, 686, 30, 17, INK);
  ellipse(188, 683, 25, 13, STEEL);
  ellipse(188, 681, 19, 9, BROTH_L);
  steam(160, 640, 90, -16, 0.6);
  steam(268, 636, 110, 18, 0.55);
})();

// L3 knife mid-chop + motion arcs
function drawKnife(): void {
  stroke(arcPts(384, 796, 58, 40, Math.PI * 1.15, Math.PI * 1.62), 5, 5, CREAM, 0.75);
  stroke(arcPts(384, 796, 76, 54, Math.PI * 1.2, Math.PI * 1.58), 4, 4, CREAM, 0.5);
  line(372, 766, 390, 792, 15, INK); // handle
  line(372, 766, 390, 792, 10, WOOD_D);
  poly([[390, 780], [456, 814], [448, 828], [382, 802]], INK);
  poly([[392, 785], [448, 813], [444, 822], [386, 800]], hex("#d7e0ea"));
}

// L4 garnish pinch: falling green bits over centre bowl
// (drawn again over the apron after the body — see below)
function garnishPinch(): void {
  for (let i = 0; i < 16; i++) {
    const gx = 492 + rnd() * 44, gy = 726 + rnd() * 50;
    circle(gx, gy, 3.8, GREEN); circle(gx, gy, 1.8, hex("#bfe3a8"));
  }
  circle(512, 714, 16, INK); circle(512, 714, 13, CORAL_L); // pinching tip
  circle(502, 706, 7, INK); circle(502, 706, 5, CORAL_L);
}

// R1 chopsticks + lifted noodle bundle from right bowl
// (called after the fan so the sticks stay in front)
function drawChopsticks(): void {
  line(814, 544, 832, 742, 10, INK);
  line(814, 544, 832, 742, 6, WOOD_D);
  line(798, 556, 804, 746, 10, INK);
  line(798, 556, 804, 746, 6, hex("#6e4520"));
  circle(814, 544, 17, INK); circle(814, 544, 14, CORAL_L); // gripping tip
  for (let i = 0; i < 11; i++) {
    const nx = 782 + i * 4.6;
    const pts: [number, number][] = [];
    for (let k = 0; k <= 16; k++) {
      const t = k / 16;
      pts.push([nx + Math.sin(t * 8 + i * 1.3) * 4, 612 + t * 162]);
    }
    stroke(pts, 4.4, 4.4, NOODLE);
  }
  ellipse(805, 608, 34, 15, NOODLE);
  for (let i = 0; i < 4; i++)
    stroke(arcPts(782 + i * 16, 604, 10, 6, Math.PI, Math.PI * 2), 4.2, 4.2, hex("#ffe9a8"));
  steam(752, 776, 70, -12, 0.45);
}

// R2 served bowl mid-air
bowl(900, 478, 140, hex("#7d9b4a"));
stroke(arcPts(900, 530, 82, 28, 0.15 * Math.PI, 0.85 * Math.PI), 5, 5, CREAM, 0.55); // motion swoosh

// R3 kettle pouring broth into the red bowl
(function kettle(): void {
  const cx = 738, cy = 556;
  // broth stream first
  const stream = bez([cx - 58, cy + 26], [cx - 84, cy + 110], [cx - 78, cy + 190], [668, 788], 30);
  stroke(stream, 11, 7, BROTH_L, 0.95);
  stroke(stream, 5, 3, hex("#ffe1a0"), 0.95);
  for (let i = 0; i < 8; i++) circle(652 + rnd() * 34, 772 + rnd() * 16, 3 + rnd() * 3, BROTH_L, 0.9);
  // body, tilted toward the bowl
  ellipse(cx, cy, 62, 54, INK);
  ellipse(cx, cy, 57, 49, STEEL_D);
  ellipse(cx - 16, cy - 16, 30, 24, STEEL, 0.9);
  // spout
  poly([[cx - 44, cy + 2], [cx - 82, cy + 34], [cx - 62, cy + 44], [cx - 30, cy + 22]], INK);
  poly([[cx - 42, cy + 6], [cx - 74, cy + 32], [cx - 62, cy + 38], [cx - 34, cy + 20]], STEEL);
  // handle + lid knob (arm tip grips the handle)
  stroke(arcPts(cx + 6, cy - 38, 40, 30, Math.PI * 1.05, Math.PI * 1.95), 10, 10, INK);
  circle(cx, cy - 52, 11, INK); circle(cx, cy - 54, 8, RED);
  circle(cx - 34, cy + 44, 16, INK); circle(cx - 34, cy + 44, 13, CORAL_L); // gripping tip
  steam(cx + 44, cy - 60, 66, 12, 0.5);
})();

// R4 round fan waving steam away
(function fan(): void {
  stroke(arcPts(876, 688, 84, 84, -0.55, 0.5), 5, 5, CREAM, 0.55);
  stroke(arcPts(876, 688, 108, 108, -0.46, 0.42), 4, 4, CREAM, 0.38);
  line(876, 688, 896, 646, 11, WOOD_D);
  circle(908, 616, 50, INK);
  circle(908, 616, 45, INDIGO);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.4;
    circle(908 + Math.cos(a) * 31, 616 + Math.sin(a) * 31, 6, CREAM, 0.95);
  }
  circle(908, 616, 14, RED, 0.95);
  circle(908, 616, 7, CREAM, 0.95);
})();
drawChopsticks();

// ---------- octopus body + head ----------
(function octopus(): void {
  const cx = 512;
  // body: big dome head flowing into torso behind the counter
  const body: [number, number][] = [];
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const rx = 166, ry = 230;
    let x = cx + Math.cos(a) * rx;
    let y = 520 + Math.sin(a) * ry;
    if (y > 700) x = cx + (x - cx) * (1 - (y - 700) / 900); // gentle taper
    body.push([x, y]);
  }
  poly(body.map(([x, y]): [number, number] => [cx + (x - cx) * 1.035, 520 + (y - 520) * 1.03]), INK);
  poly(body, CORAL);
  // warm light side + shade side
  ellipse(cx - 66, 442, 82, 108, CORAL_L, 0.6);
  ellipse(cx + 104, 530, 44, 150, CORAL_D, 0.45);
  // head spots
  for (const [sx, sy, sr] of [[392, 420, 9], [632, 420, 9], [376, 478, 7], [648, 478, 7]] as [number, number, number][])
    circle(sx, sy, sr, CORAL_D, 0.55);
  // apron
  poly([[cx - 102, 612], [cx + 102, 612], [cx + 120, 812], [cx - 120, 812]], INK);
  poly([[cx - 95, 618], [cx + 95, 618], [cx + 112, 806], [cx - 112, 806]], CREAM);
  poly([[cx - 95, 618], [cx - 36, 618], [cx - 46, 806], [cx - 112, 806]], hex("#ffe6c4"), 0.9);
  rect(cx - 42, 722, 84, 58, hex("#f7e3c2"));
  stroke([[cx - 42, 722], [cx + 42, 722], [cx + 42, 780], [cx - 42, 780], [cx - 42, 722]], 4, 4, hex("#d9b078"));
  // apron straps (outlined, up to the neckerchief) + buttons
  line(cx - 90, 622, cx - 62, 566, 17, INK);
  line(cx + 90, 622, cx + 62, 566, 17, INK);
  line(cx - 90, 622, cx - 62, 566, 11, CREAM);
  line(cx + 90, 622, cx + 62, 566, 11, CREAM);
  circle(cx - 74, 648, 8, RED); circle(cx + 74, 648, 8, RED);
  // red neckerchief
  poly([[cx - 58, 560], [cx + 58, 560], [cx, 630]], INK);
  poly([[cx - 50, 564], [cx + 50, 564], [cx, 620]], RED);
  circle(cx, 574, 15, INK); circle(cx, 572, 12, hex("#e05244"));

  // ----- face: focused, mid-rush -----
  // cheeks
  ellipse(cx - 112, 492, 34, 20, hex("#f28a6b"), 0.85);
  ellipse(cx + 112, 492, 34, 20, hex("#f28a6b"), 0.85);
  // eyes looking toward the strainer (left), determined
  for (const ex of [cx - 66, cx + 66]) {
    ellipse(ex, 452, 37, 43, INK);
    ellipse(ex, 450, 33, 39, hex("#ffffff"));
    circle(ex - 11, 458, 17, hex("#2a1608"));
    circle(ex - 17, 450, 6, hex("#ffffff"));
    circle(ex - 4, 466, 3.4, hex("#ffffff"), 0.9);
  }
  // angled brows
  stroke(bez([cx - 108, 398], [cx - 78, 384], [cx - 52, 392], [cx - 34, 408], 16), 13, 10, INK);
  stroke(bez([cx + 108, 398], [cx + 78, 384], [cx + 52, 392], [cx + 34, 408], 16), 13, 10, INK);
  // wide determined grin, calling the next order
  const grin: [number, number][] = [[cx - 42, 514]];
  for (let i = 0; i <= 20; i++) {
    const a = (i / 20) * Math.PI;
    grin.push([cx - 42 + (i / 20) * 84, 514 + Math.sin(a) * 34]);
  }
  grin.push([cx + 42, 514]);
  poly(grin.map(([x, y]): [number, number] => [cx + (x - cx) * 1.12, 514 + (y - 514) * 1.18]), INK);
  poly(grin, hex("#7a2d1a"));
  ellipse(cx, 540, 21, 9, hex("#ef7d9b"));
  rect(cx - 34, 514, 68, 10, hex("#ffffff"));
  line(cx - 42, 514, cx + 42, 514, 5, INK);
  // sweat drops flying (the humour of the rush)
  for (const [dx, dy, dr] of [[cx - 198, 428, 13], [cx + 202, 498, 12], [cx - 186, 502, 10]] as [number, number, number][]) {
    poly([[dx, dy - dr * 1.7], [dx + dr, dy + dr * 0.6], [dx - dr, dy + dr * 0.6]], INK);
    circle(dx, dy + dr * 0.35, dr * 0.82, INK);
    poly([[dx, dy - dr * 1.45], [dx + dr * 0.78, dy + dr * 0.55], [dx - dr * 0.78, dy + dr * 0.55]], hex("#8fd4ee"));
    circle(dx, dy + dr * 0.35, dr * 0.62, hex("#8fd4ee"));
    circle(dx - dr * 0.25, dy + dr * 0.15, dr * 0.22, hex("#ffffff"));
  }

  // ----- chef headband (hachimaki) with flying tails -----
  // tails first, streaming right
  poly([[cx + 150, 402], [cx + 274, 352], [cx + 288, 388], [cx + 164, 444]], INK);
  poly([[cx + 154, 408], [cx + 266, 364], [cx + 278, 386], [cx + 168, 436]], NAVY);
  poly([[cx + 158, 448], [cx + 264, 438], [cx + 258, 476], [cx + 166, 482]], INK);
  poly([[cx + 162, 454], [cx + 254, 446], [cx + 250, 470], [cx + 170, 474]], NAVY);
  for (const [dx, dy] of [[cx + 222, 384], [cx + 254, 374], [cx + 220, 456]] as [number, number][])
    circle(dx, dy, 7, CREAM, 0.95);
  // band across the forehead (centreline crosses at y~335, sides y~448)
  const band = arcPts(cx, 520, 170, 185, Math.PI * 1.13, Math.PI * 1.87, 44);
  stroke(band, 56, 56, INK);
  stroke(band, 46, 46, NAVY);
  const bandHi = arcPts(cx, 520, 170, 185, Math.PI * 1.2, Math.PI * 1.8, 36)
    .map(([x, y]): [number, number] => [x, y - 11]);
  stroke(bandHi, 13, 13, INDIGO, 0.9);
  // white dots + red disc at the centre of the band
  for (let i = 0; i < 9; i++) {
    const a = Math.PI * (1.2 + i * 0.075);
    if (i === 4) continue;
    circle(cx + Math.cos(a) * 170, 520 + Math.sin(a) * 185, 8, CREAM, 0.95);
  }
  circle(cx, 335, 26, INK);
  circle(cx, 335, 22, CREAM);
  circle(cx, 335, 14, RED);
  // knot on the right
  circle(cx + 158, 424, 24, INK);
  circle(cx + 158, 424, 20, NAVY);
  circle(cx + 150, 416, 6, CREAM, 0.9);
})();

// L4 arm redrawn over the apron so the garnish pinch reads clearly
// (its first pass tucked the root behind the body)
arm([402, 725], [428, 678], [482, 688], [512, 714], 50, 25);

// ---------- counter row in the foreground ----------
// chopping board with scallions (centre-left)
poly([[292, 778], [448, 778], [438, 820], [302, 820]], INK);
poly([[298, 782], [442, 782], [434, 816], [308, 816]], hex("#d9b078"));
for (let i = 0; i < 26; i++) {
  const gx = 326 + rnd() * 92, gy = 790 + rnd() * 18;
  circle(gx, gy, 4.6, GREEN); circle(gx, gy, 2.2, hex("#bfe3a8"));
}
for (let i = 0; i < 4; i++)
  stroke(bez([316, 772 + i * 5], [354, 764 + i * 5], [392, 768 + i * 5], [422, 760 + i * 6], 16), 6, 4, GREEN_D);
drawKnife();
// bowls on the counter: garnish bowl centre, broth bowl, chopstick bowl
bowl(520, 788, 142, INDIGO);
bowl(665, 792, 132, RED);
bowl(805, 788, 150, INDIGO);
garnishPinch();

// ---------- customers at the counter (foreground corners) ----------
// left: a cat customer, paw raised for one more bowl
(function cat(): void {
  const cx = 108, cy = 958;
  // raised paw
  stroke(bez([cx + 62, cy + 30], [cx + 108, cy - 6], [cx + 122, cy - 44], [cx + 118, cy - 82], 24), 34, 30, INK);
  stroke(bez([cx + 62, cy + 30], [cx + 108, cy - 6], [cx + 122, cy - 44], [cx + 118, cy - 82], 24), 26, 22, hex("#e8a34d"));
  circle(cx + 118, cy - 88, 21, INK); circle(cx + 118, cy - 88, 17, hex("#f2b266"));
  for (const dx of [-11, 0, 11]) circle(cx + 118 + dx, cy - 104, 6.5, INK), circle(cx + 118 + dx, cy - 104, 4.6, hex("#f2b266"));
  // ears + head (seen from behind-side)
  poly([[cx - 66, cy - 52], [cx - 78, cy - 122], [cx - 18, cy - 84]], INK);
  poly([[cx - 60, cy - 60], [cx - 68, cy - 108], [cx - 26, cy - 80]], hex("#e8a34d"));
  poly([[cx - 58, cy - 70], [cx - 62, cy - 98], [cx - 38, cy - 78]], hex("#ef9db4"));
  poly([[cx + 66, cy - 52], [cx + 80, cy - 120], [cx + 20, cy - 84]], INK);
  poly([[cx + 60, cy - 60], [cx + 70, cy - 106], [cx + 28, cy - 80]], hex("#e8a34d"));
  poly([[cx + 56, cy - 70], [cx + 62, cy - 96], [cx + 38, cy - 78]], hex("#ef9db4"));
  ellipse(cx, cy, 82, 76, INK);
  ellipse(cx, cy - 3, 77, 71, hex("#f2b266"));
  // tabby stripes
  for (const dx of [-34, 0, 34])
    stroke(bez([cx + dx, cy - 70], [cx + dx, cy - 48], [cx + dx, cy - 40], [cx + dx, cy - 26], 10), 8, 6, hex("#c97e33"));
  ellipse(cx, cy + 62, 96, 52, INK);
  ellipse(cx, cy + 58, 90, 48, hex("#3f7d7a")); // little jacket
})();
// right: a kid with a topknot bun, hands up in delight
(function kid(): void {
  const cx = 916, cy = 962;
  stroke(bez([cx - 66, cy + 34], [cx - 112, cy + 2], [cx - 124, cy - 36], [cx - 118, cy - 74], 24), 32, 27, INK);
  stroke(bez([cx - 66, cy + 34], [cx - 112, cy + 2], [cx - 124, cy - 36], [cx - 118, cy - 74], 24), 24, 20, hex("#c94f43"));
  circle(cx - 118, cy - 82, 17, INK); circle(cx - 118, cy - 82, 13, hex("#f2c49b"));
  ellipse(cx, cy + 66, 100, 54, INK);
  ellipse(cx, cy + 62, 94, 50, hex("#c94f43")); // sweater
  ellipse(cx, cy, 76, 72, INK);
  ellipse(cx, cy - 3, 71, 67, hex("#3a2a20")); // hair from behind
  ellipse(cx - 20, cy - 26, 34, 26, hex("#55402e"), 0.9);
  circle(cx, cy - 82, 30, INK); circle(cx, cy - 84, 26, hex("#3a2a20")); // bun
  circle(cx + 20, cy - 96, 10, RED); // hair tie bauble
  // ears
  circle(cx - 72, cy + 6, 13, INK); circle(cx - 72, cy + 6, 9, hex("#f2c49b"));
  circle(cx + 72, cy + 6, 13, INK); circle(cx + 72, cy + 6, 9, hex("#f2c49b"));
})();
// their bowls, just served across the counter (swoosh = still moving)
stroke(arcPts(252, 926, 76, 24, 0.15 * Math.PI, 0.85 * Math.PI), 5, 5, CREAM, 0.5);
bowl(252, 878, 126, hex("#7d9b4a"));
stroke(arcPts(762, 930, 72, 22, 0.15 * Math.PI, 0.85 * Math.PI), 5, 5, CREAM, 0.5);
bowl(762, 884, 120, NAVY);

// sparkle in the warm air
for (let i = 0; i < 26; i++) {
  const sx = 60 + rnd() * 900, sy = 90 + rnd() * 560;
  circle(sx, sy, 2.6, LANTERN_L, 0.55);
}

// ---------- downsample 2x -> 1024, warm vignette ----------
const out = new Uint8ClampedArray(W * W * 4);
for (let y = 0; y < W; y++)
  for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0;
    for (let dy = 0; dy < S; dy++)
      for (let dx = 0; dx < S; dx++) {
        const i = ((y * S + dy) * RW + (x * S + dx)) * 4;
        r += buf[i]; g += buf[i + 1]; b += buf[i + 2];
      }
    const o = (y * W + x) * 4;
    const d = Math.hypot(x - 512, y - 470) / 720;
    const vig = 1 - 0.3 * Math.max(0, d - 0.55) * Math.max(0, d - 0.55) * 2.2;
    const warm = 1 + 0.05 * Math.max(0, 1 - d);
    out[o] = (r / 4) * vig * warm;
    out[o + 1] = (g / 4) * vig;
    out[o + 2] = (b / 4) * vig * (2 - warm);
    out[o + 3] = 255;
  }

// ---------- PNG encoder ----------
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, data.length);
  const body = new Uint8Array(4 + data.length);
  body.set([...type].map((ch) => ch.charCodeAt(0)), 0);
  body.set(data, 4);
  const crc = new Uint8Array(4);
  new DataView(crc.buffer).setUint32(0, crc32(body));
  const all = new Uint8Array(4 + body.length + 4);
  all.set(len, 0); all.set(body, 4); all.set(crc, 4 + body.length);
  return all;
}
const raw = new Uint8Array(W * (W * 4 + 1));
for (let y = 0; y < W; y++) {
  raw[y * (W * 4 + 1)] = 0;
  raw.set(out.subarray(y * W * 4, (y + 1) * W * 4), y * (W * 4 + 1) + 1);
}
const ihdr = new Uint8Array(13);
const dv = new DataView(ihdr.buffer);
dv.setUint32(0, W); dv.setUint32(4, W);
ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", new Uint8Array(0)),
]);

const destination = process.env.ENTRY_OUT || "/output/entry.png";
mkdirSync(dirname(destination), { recursive: true });
writeFileSync(destination, png);
console.log("wrote", destination, png.length, "bytes — eight arms, one ramen pot");
