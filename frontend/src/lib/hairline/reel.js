/**
 * Reel: a tape deck of two reels on a rounded base, a conversation wound on
 * tape. The pointer scrubs it left to right: the tape pays out from the left
 * reel onto the right one, both turn, and the span between them stays taut.
 * At rest it is a third of the way through, with one bright spoke on the left
 * hub. The slider is the stiffness of the scrub spring, as a share of the
 * default.
 *
 * The pattern: scrub. One spring on one number, the position along the tape.
 */
const {
  Cam, clamp, facing, fit, open, poly, prism, proj, rings, rrect, ringAt, hull, run,
  spring, stepS, disposer, mk, place, pointer, put, register, solid, seg,
} = HL;

const GAP = 26, FR = 27, TMIN = 9, TMAX = 23, REST_P = 0.34, HUB = 7, TURNS = 3, TZ = 14;
const L = { x: 0, y: 0 }, R = { x: GAP + 2 * FR, y: 0 };

/** A near-round footprint: sixteen sides, as rule 09 asks of a large round. */
const round = (c, r) => rrect(c.x - r, c.y - r, c.x + r, c.y + r, r, 14);

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  // data-empty: no tape on either reel, only the bare hubs.
  const EMPTY = stage.dataset.empty === "1";
  const C = Cam(45, 0.5, 1.85);
  fit(C, [[-FR - 4, -FR - 4, -4], [R.x + FR + 4, R.y + FR + 4, -4], [R.x + FR + 4, -FR - 4, TZ + 2], [-FR - 4, R.y + FR + 4, TZ + 2]], 200, 166);
  const P = proj(C), front = facing(C);

  const g = mk("g", {}, svg);
  const [br, bi] = rings(-FR - 8, -FR - 8, R.x + FR + 8, FR + 8, 9, 2.2);
  put(solid(g), prism(P, front, br, bi, -4, 0));

  /** One reel: a flange, tape wound to radius `rt`, a hub with three spokes. */
  function reel(c) {
    const fl = solid(g), tape = solid(g), hub = solid(g), grp = mk("g", {}, g);
    const spokes = [0, 1, 2].map((k) => mk("ellipse", { rx: 1.3, ry: 0.7, class: k === 0 ? "dot" : "dot m" }, grp));
    put(fl, prism(P, front, round(c, FR), round(c, FR - 1.6), 0, 2));
    return { c, tape, hub, spokes };
  }
  // The tape is painted first, so the reels' opaque plates cover it where it runs behind them.
  const taut = mk("path", { class: "nf lo" }, g);
  // The left reel is farther back (smaller x), so it is painted first.
  const reels = [reel(L), reel(R)];

  let last = NaN;
  function draw(p) {
    if (p === last) return;
    last = p;
    const rts = EMPTY ? [TMIN, TMIN] : [TMIN + (TMAX - TMIN) * (1 - p), TMIN + (TMAX - TMIN) * p];
    reels.forEach((rl, k) => {
      const rt = rts[k];
      if (!EMPTY) put(rl.tape, prism(P, front, round(rl.c, rt), round(rl.c, rt - 1.2), 2, TZ));
      put(rl.hub, prism(P, front, round(rl.c, HUB), round(rl.c, HUB - 1.2), EMPTY ? 2 : TZ, EMPTY ? 3.4 : TZ + 1.4));
      const th = (k ? -1 : 1) * p * TURNS * Math.PI * 2;
      rl.spokes.forEach((el, s) => {
        const a = th + (s * 2 * Math.PI) / 3;
        place(el, P(rl.c.x + Math.cos(a) * 3.6, rl.c.y + Math.sin(a) * 3.6, EMPTY ? 3.4 : TZ + 1.4));
      });
    });
    // the tape runs between the near edges of the two reels
    if (!EMPTY) taut.setAttribute("d", seg(P(L.x, L.y + rts[0], 7), P(R.x, R.y + rts[1], 7)));
  }

  const sp = spring(REST_P, { eps: 0.0005 });
  let scrubbing = false;
  const B = register(stage, (dt) => { const m = stepS(sp, dt); draw(sp.x); return m; });
  bag.add(B.unregister);
  draw(REST_P);

  const x0 = P(L.x, L.y, 0)[0], x1 = P(R.x, R.y, 0)[0];
  function scrub(on, p) {
    if (on !== scrubbing) {
      scrubbing = on;
      reels[0].spokes.forEach((el, k) => el.setAttribute("class", "dot" + (k === 0 && !on ? "" : " m")));
      taut.classList.toggle("hi", on);
    }
    sp.t = on ? clamp(p, 0, 1) : REST_P;
    read.textContent = on ? String(Math.round(sp.t * 100)).padStart(2, "0") : "rest";
    B.wake();
  }

  bag.add(pointer(stage, {
    move: ([x, y]) => { if (y > 70 && y < 270) scrub(true, (x - x0) / (x1 - x0)); else scrub(false); },
    leave: () => scrub(false),
  }));
  bag.add(() => svg.replaceChildren());

  return {
    set: (v) => { sp.k = 100 * v; },
    destroy: bag.dispose,
  };
}

hairline({
  name: "reel",
  means: "A tape deck of two reels: scrub across it and the tape pays out from one reel onto the other.",
  rules: [3, 5, 8, 9],
  range: [0.5, 1, 2],
  tour: [[120, 170], [200, 175], [290, 165], null],
  mount,
});
