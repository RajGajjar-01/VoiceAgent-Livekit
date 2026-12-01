/**
 * Turn: one spoken reply as four blocks laid end to end on a track, each as
 * long as its stage takes. Listen carries a level meter, wait three pending
 * dots, think a grid of dots, speak a speaker ring. The stage under the
 * pointer rises and takes the bright edge; its neighbours rise a little,
 * staggered out from it. At rest the slowest stage holds the bright mark.
 * The slider is the stagger, in ms.
 *
 * Data: a host may set data-spans="0.19,0.34,0.62,0.26" (seconds per stage)
 * on the stage. The blocks then take those proportions, the slowest holds the
 * rest mark, and the read-out names the stage with its time. Without it the
 * figure shows a typical reply.
 *
 * The pattern: one of many, stepped. Tweens, a stagger by distance, and a hit
 * test on each block's rest silhouette, which never moves.
 */
const {
  Cam, clamp, fit, facing, flatDot, hull, place, poly, prism, proj, ringAt, rings, rrect, seg,
  tdone, tset, tval, tween, disposer, mk, pointer, put, register, solid,
} = HL;

const D = 26, GAP = 4, LIFT = 14, TOTAL = 156, MIN = 20;
const NAMES = ["listen", "wait", "think", "speak"];
const TYPICAL = [34, 22, 62, 38], HEIGHTS = [16, 9, 22, 15];

/** Whether a screen point lies inside a convex polygon. */
function inside(pts, [x, y]) {
  let sign = 0;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
    const c = Math.sign((bx - ax) * (y - ay) - (by - ay) * (x - ax));
    if (c && sign && c !== sign) return false;
    if (c) sign = c;
  }
  return true;
}

/** Block lengths from seconds per stage: proportional, each at least MIN, summing to about TOTAL. */
function lengths(secs) {
  const sum = secs ? secs.reduce((a, b) => a + b, 0) : 0;
  if (!secs || secs.length !== 4 || !(sum > 0) || secs.some((v) => !(v >= 0))) return TYPICAL;
  const free = TOTAL - 4 * MIN;
  return secs.map((v) => MIN + (v / sum) * free);
}

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let stag = value;

  const raw = (stage.dataset.spans || "").split(",").filter(Boolean).map(Number);
  const secs = raw.length === 4 ? raw : null;
  const lens = lengths(secs);
  const BLOCKS = [];
  lens.reduce((x, len, i) => (BLOCKS.push({ x0: x, x1: x + len, h0: HEIGHTS[i] }), x + len + GAP), 0);
  const XE = BLOCKS[3].x1, cy = D / 2;
  // the rest mark sits on the slowest stage
  const SLOW = lens.indexOf(Math.max(...lens));

  const C = Cam(45, 0.5, 1.75);
  const extreme = BLOCKS.flatMap((b) => [[b.x0, 0, b.h0 + LIFT], [b.x1, D, b.h0 + LIFT]]);
  fit(C, [[-7, -7, -4], [XE + 7, D + 7, -4], [XE + 7, -7, 0], [-7, D + 7, 0], ...extreme], 200, 166);
  const P = proj(C), front = facing(C);

  const g = mk("g", {}, svg);
  const [tr, ti] = rings(-7, -7, XE + 7, D + 7, 7, 2.2);
  put(solid(g), prism(P, front, tr, ti, -4, 0));

  // Back to front: blocks run along +x, so ascending x is far to near.
  BLOCKS.forEach((b, i) => {
    [b.ring, b.inner] = rings(b.x0, 0, b.x1, D, 4, 1.4);
    b.el = solid(g);
    b.len = b.x1 - b.x0;
    b.mid = (b.x0 + b.x1) / 2;
    b.a = tween(0);
    b.drawn = NaN;
    if (i === 0) b.meter = mk("path", { class: "nf lo" }, g);
    if (i === 1) b.dots = [-5, 0, 5].map(() => flatDot(g, C, 0.9, "dot off"));
    if (i === 2) b.dots = Array.from({ length: 9 }, () => flatDot(g, C, 0.9, "dot m"));
    if (i === 3) b.cone = [mk("path", { class: "nf lo" }, g), mk("path", { class: "nf" }, g)];
    // the hit area: the rest silhouette, stretched to the lifted top, so a rising block stays under the pointer
    b.hit = hull(ringAt(P, b.ring, 0).concat(ringAt(P, b.ring, b.h0 + LIFT)));
  });

  /** Lights or dims a block's own mark: the meter, the middle wait dot, the centre think dot, the inner ring. */
  function mark(i, on) {
    const b = BLOCKS[i];
    if (i === 0) b.meter.setAttribute("class", on ? "nf hi" : "nf lo");
    if (i === 1) b.dots[1].setAttribute("class", on ? "dot" : "dot off");
    if (i === 2) b.dots[4].setAttribute("class", on ? "dot" : "dot m");
    if (i === 3) b.cone[1].setAttribute("class", on ? "nf hi" : "nf");
  }
  mark(SLOW, true);

  function draw(b, lift) {
    if (lift === b.drawn) return;
    b.drawn = lift;
    const h = b.h0 + lift, x = b.mid;
    put(b.el, prism(P, front, b.ring, b.inner, 0, h));
    if (b.meter) {
      // as many level bars as the block has room for, centred
      const n = clamp(Math.floor((b.len - 6) / 5), 2, 5), x0 = x - ((n - 1) * 5) / 2;
      b.meter.setAttribute("d", [3, 6, 9, 5, 2.5].slice(0, n).map((r, k) => seg(P(x0 + k * 5, cy - r, h), P(x0 + k * 5, cy + r, h))).join(""));
    }
    if (b.dots && b.dots.length === 3) b.dots.forEach((el, k) => place(el, P(x + (k - 1) * 4.5, cy, h)));
    if (b.dots && b.dots.length === 9) b.dots.forEach((el, k) => place(el, P(x + ((k % 3) - 1) * 5, cy + (Math.floor(k / 3) - 1) * 5, h)));
    if (b.cone) {
      const R = Math.min(9, b.len / 2 - 3);
      [R, R / 2].forEach((r, k) => b.cone[k].setAttribute("d", poly(ringAt(P, rrect(x - r, cy - r, x + r, cy + r, r, 4), h))));
    }
  }

  const B = register(stage, (_dt, now) => {
    let moving = false;
    for (const b of BLOCKS) { draw(b, tval(b.a, now)); if (!tdone(b.a, now)) moving = true; }
    return moving;
  });
  bag.add(B.unregister);

  /** The nearest block whose rest silhouette holds the point; -1 outside. */
  function hit(p) {
    for (let i = BLOCKS.length - 1; i >= 0; i--) if (inside(BLOCKS[i].hit, p)) return i;
    return -1;
  }

  let act = -1;
  function setActive(a) {
    if (a === act) return;
    const now = performance.now(), from = a >= 0 ? a : act;
    act = a;
    BLOCKS.forEach((b, i) => {
      const d = Math.abs(i - a);
      tset(b.a, a < 0 ? 0 : d === 0 ? LIFT : (LIFT * 0.3) / d, now, Math.abs(i - from) * stag);
      b.el.sil.classList.toggle("hi", i === a);
      // one bright place: the chosen stage, or the slowest at rest
      mark(i, a < 0 ? i === SLOW : i === a);
    });
    read.textContent = a < 0 ? "rest" : NAMES[a] + (secs ? " " + Math.round(secs[a] * 1000) + "ms" : "");
    B.wake();
  }

  bag.add(pointer(stage, { move: (p) => setActive(hit(p)), leave: () => setActive(-1) }));
  bag.add(() => svg.replaceChildren());

  return { set: (v) => { stag = v; }, destroy: bag.dispose };
}

hairline({
  name: "turn",
  means: "One reply as four stages laid end to end, each as long as it takes: listen, wait, think, speak.",
  rules: [1, 2, 4, 5],
  range: [0, 40, 90],
  tour: [[117, 116], [209, 152], [278, 198], null],
  mount,
});
