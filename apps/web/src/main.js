// twcommute.com: the bus riding the route as you scroll, and each stop's small demonstration.
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

// The bus follows a point just below the middle of the screen, from the first stop to the last,
// and turns yellow while it is at a stop, as buses do on the app's map.
const route = document.querySelector(".route");
const rail = route?.querySelector(".rail");
const bus = rail?.querySelector(".bus");
const stops = route ? [...route.querySelectorAll(".stop")] : [];
let marks = [];

function measure() {
  marks = stops.map((stop) => {
    const dot = stop.querySelector(".dot");
    return { stop, y: stop.offsetTop + dot.offsetTop + dot.offsetHeight / 2 };
  });
}

let queued = false;
function place() {
  queued = false;
  if (!rail || marks.length === 0) return;
  const first = marks[0].y;
  const last = marks[marks.length - 1].y;
  const anchor = window.scrollY + window.innerHeight * 0.55 - route.offsetTop;
  const y = Math.min(last, Math.max(first, anchor));
  let atStop = false;
  for (const m of marks) {
    const reached = m.y <= y + 28;
    m.stop.classList.toggle("reached", reached);
    if (Math.abs(m.y - y) < 28) atStop = true;
  }
  rail.style.setProperty("--progress", String(y / rail.offsetHeight));
  if (bus) {
    bus.style.transform = `translateY(${y - bus.offsetHeight / 2}px) rotate(180deg)`;
    bus.classList.toggle("at-stop", atStop);
  }
}

function queue() {
  if (!queued) {
    queued = true;
    requestAnimationFrame(place);
  }
}

if (route) {
  measure();
  place();
  addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", () => {
    measure();
    queue();
  });
  // Fonts and images change the layout after first paint.
  addEventListener("load", () => {
    measure();
    queue();
  });
}

// Step a number roll (5, 4, 3) through its values.
function roll(el, steps, every, first = 0) {
  const r = el.querySelector(".roll");
  if (!r) return;
  if (reduce) {
    r.style.setProperty("--step", String(steps));
    return;
  }
  for (let i = 1; i <= steps; i++) setTimeout(() => r.style.setProperty("--step", String(i)), first + every * (i - 1));
}

// One question cycling through eight languages while it is on screen.
let phraseTimer = 0;
function phrases(el, on) {
  const items = [...el.querySelectorAll("li")];
  if (reduce || items.length === 0) return;
  clearInterval(phraseTimer);
  if (!on) return;
  let i = items.findIndex((li) => li.classList.contains("on"));
  if (i < 0) {
    i = 0;
    items[0].classList.add("on");
  }
  phraseTimer = setInterval(() => {
    if (document.hidden) return;
    items[i].classList.remove("on");
    i = (i + 1) % items.length;
    items[i].classList.add("on");
  }, 2200);
}

const seen = new WeakSet();
const io = new IntersectionObserver(
  (entries) => {
    for (const { target, isIntersecting } of entries) {
      const kind = target.dataset.anim;
      if (kind === "phrases") phrases(target, isIntersecting);
      if (!isIntersecting || seen.has(target)) continue;
      seen.add(target);
      target.classList.add("in");
      if (kind === "countdown") roll(target, 2, 2600, 500);
      if (kind === "bikes") roll(target, 3, 260, 200);
    }
  },
  { threshold: 0.5 },
);
for (const el of document.querySelectorAll("[data-anim]")) io.observe(el);
