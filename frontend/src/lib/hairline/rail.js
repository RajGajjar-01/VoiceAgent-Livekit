/**
 * Rail: a week as seven pegs on a rounded rail, each as tall as its day is
 * full, the weekend short. The peg under the pointer rises and takes the bright
 * edge; its neighbours rise a little less, the farther the less, staggered out
 * from it. At rest today's peg, the tallest, carries the bright dot.
 * The slider is the stagger, in ms.
 *
 * The pattern: one of many, in a single row. Tweens, a stagger by distance, and
 * a hit test on each peg's rest column, which never moves.
 */
const {
  Cam, fit, facing, prism, proj, rings, tdone, tset, tval, tween,
  disposer, mk, place, pointer, put, register, solid,
} = HL;

const N = 7, G = 17, FOOT = 9, TODAY = 3, RX0 = -8, RX1 = N * G - 1, RY0 = -4, RY1 = FOOT + 4;

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let stag = value;
  // data-empty: a week with nothing in it, every peg a low stub.
  const EMPTY = stage.dataset.empty === "1";
  const HS = EMPTY ? [4, 6, 3, 7, 4, 3, 2] : [26, 34, 22, 46, 30, 14, 10], LIFT = EMPTY ? 10 : 22, TOP = Math.max(...HS);

  const C = Cam(45, 0.5, EMPTY ? 2.9 : 2.3);
  fit(C, [[RX0, RY0, -5], [RX1, RY1, -5], [RX1, RY0, 0], [RX0, RY1, 0], [0, 0, TOP + LIFT], [RX1, RY1, TOP + LIFT]], 200, 166);
  const P = proj(C), front = facing(C);

  const g = mk("g", {}, svg);
  const [rr, ri] = rings(RX0, RY0, RX1, RY1, 5, 1.6);
  put(solid(g), prism(P, front, rr, ri, -5, 0));

  const cy = (RY0 + RY1) / 2 - 2, cx = (i) => i * G + FOOT / 2 + 1;
  const pegs = HS.map((h0, i) => {
    const [ring, inner] = rings(cx(i) - FOOT / 2, cy - FOOT / 2, cx(i) + FOOT / 2, cy + FOOT / 2, 2.6, 1);
    const el = solid(g), dot = mk("ellipse", { rx: 1.5, ry: 0.8, class: "dot off" }, g);
    return { h0, ring, inner, el, dot, a: tween(0), drawn: NaN };
  });

  function draw(p, lift) {
    if (lift === p.drawn) return;
    p.drawn = lift;
    const h = p.h0 + lift;
    put(p.el, prism(P, front, p.ring, p.inner, 0, h));
    place(p.dot, P(cx(pegs.indexOf(p)), cy, h));
  }

  let act = -1;
  const mark = (a) => pegs.forEach((p, i) => p.dot.setAttribute("class", "dot" + (i === (a < 0 ? TODAY : a) ? "" : " off")));
  mark(-1);

  const B = register(stage, (_dt, now) => {
    let moving = false;
    for (const p of pegs) { draw(p, tval(p.a, now)); if (!tdone(p.a, now)) moving = true; }
    return moving;
  });
  bag.add(B.unregister);

  /** The peg whose rest column holds the point, nearest across; -1 outside. Rest poses only, so a rising peg cannot flip it. */
  function hit([x, y]) {
    let best = -1, bd = G * 0.7;
    pegs.forEach((p, i) => {
      const top = P(cx(i), cy, p.h0 + LIFT)[1] - 4, bot = P(cx(i), cy, -5)[1] + 6, d = Math.abs(x - P(cx(i), cy, 0)[0]);
      if (y >= top && y <= bot && d < bd) { bd = d; best = i; }
    });
    return best;
  }

  function setActive(a) {
    if (a === act) return;
    const now = performance.now(), from = a >= 0 ? a : act;
    act = a;
    pegs.forEach((p, i) => {
      const d = Math.abs(i - a);
      tset(p.a, a < 0 ? 0 : d === 0 ? LIFT : (LIFT * 0.4) / d, now, Math.abs(i - from) * stag);
      p.el.sil.classList.toggle("hi", i === a);
    });
    mark(a);
    read.textContent = a < 0 ? "rest" : "day " + (a + 1);
    B.wake();
  }

  bag.add(pointer(stage, { move: (p) => setActive(hit(p)), leave: () => setActive(-1) }));
  bag.add(() => svg.replaceChildren());

  return { set: (v) => { stag = v; }, destroy: bag.dispose };
}

hairline({
  name: "rail",
  means: "A week of seven pegs on a rail, each as tall as its day is full: the one under the pointer rises, its neighbours follow.",
  rules: [1, 2, 3, 8],
  range: [0, 40, 90],
  tour: [[130, 190], [215, 150], [300, 130], null],
  mount,
});
