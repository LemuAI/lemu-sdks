import type { Dict } from "./types";
import { d, safe, w } from "./util";

/*
 * Landing page motion, chosen in the editor or by Copilot and run only by this
 * runtime (pages never carry their authors' scripts):
 *
 * - entrance animations: sections with `lp-anim lp-anim-<name>` animate their
 *   parts in, one after another, when they scroll into view;
 * - count-up numbers: `[data-lp-count]` counts its number up from zero;
 * - carousels: `.lp-carousel` gets arrows and, with `data-autoplay`, moves on
 *   by itself until the visitor touches it.
 *
 * Everything shows as plain content without this file, and visitors who ask
 * for reduced motion get the content without movement.
 */

type Root = Document | ShadowRoot;

// Lists whose items come in one by one rather than as one block.
const LISTS = ".lp-grid,.lp-stats,.lp-gallery,.lp-logos,.lp-faq,.lp-split";
const MAX_STAGGER = 8;

export function motion(root: Root): void {
  const reduce = !!safe(() => w.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const observe = watcher(reduce);
  root.querySelectorAll(".lp-anim").forEach((el) => entrance(el as HTMLElement, observe));
  root.querySelectorAll("[data-lp-count]").forEach((el) => countUp(el as HTMLElement, observe, reduce));
  root.querySelectorAll(".lp-carousel").forEach((el) => carousel(el as HTMLElement, reduce));
  w.__lemuMotion = 1;
}

type Observe = (el: Element, onVisible: () => void) => void;

/** Runs `onVisible` once when the element scrolls into view (at once without IntersectionObserver). */
function watcher(reduce: boolean): Observe {
  if (reduce || !w.IntersectionObserver) return (_el, onVisible) => onVisible();
  const waiting = new Map<Element, () => void>();
  const io = new w.IntersectionObserver(
    (entries: Dict[]) =>
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const run = waiting.get(entry.target);
        waiting.delete(entry.target);
        io.unobserve(entry.target);
        if (run) run();
      }),
    { threshold: 0.15, rootMargin: "0px 0px -40px 0px" }
  );
  return (el, onVisible) => {
    waiting.set(el, onVisible);
    io.observe(el);
  };
}

function entrance(section: HTMLElement, observe: Observe): void {
  if ((section as Dict)._lemuMotion) return;
  (section as Dict)._lemuMotion = true;
  const inner = (section.querySelector(".lp-inner") as HTMLElement | null) || section;
  const parts: HTMLElement[] = [];
  Array.from(inner.children).forEach((child) => {
    const el = child as HTMLElement;
    if (el.matches && el.matches(LISTS) && el.children.length) parts.push(...(Array.from(el.children) as HTMLElement[]));
    else parts.push(el);
  });
  parts.forEach((el, i) => {
    el.classList.add("lp-a");
    el.style.setProperty("--lp-i", String(Math.min(i, MAX_STAGGER)));
  });
  section.classList.add("lp-ready");
  observe(section, () => section.classList.add("lp-in"));
}

export interface Count {
  before: string;
  value: number;
  after: string;
  decimals: number;
  /** "en-IN" for 1,00,000; "en-US" for 100,000; "" for no separators. */
  grouping: string;
}

/** The number inside a value like "10,000+", "₹2.5 Cr", "98%" or "4.8/5". */
export function parseCount(text: string): Count | null {
  const m = /\d[\d,]*(?:\.\d+)?/.exec(text);
  if (!m) return null;
  const raw = m[0].replace(/,+$/, "");
  const value = parseFloat(raw.replace(/,/g, ""));
  if (!isFinite(value)) return null;
  const decimals = (raw.split(".")[1] || "").length;
  const grouping = !raw.includes(",") ? "" : /\d,\d\d,\d{3}/.test(raw) ? "en-IN" : "en-US";
  return { before: text.slice(0, m.index), value, after: text.slice(m.index + raw.length), decimals, grouping };
}

export function formatCount(c: Count, n: number): string {
  const fixed = n.toFixed(c.decimals);
  const shown = c.grouping
    ? Number(fixed).toLocaleString(c.grouping, { minimumFractionDigits: c.decimals, maximumFractionDigits: c.decimals })
    : fixed;
  return c.before + shown + c.after;
}

function countUp(el: HTMLElement, observe: Observe, reduce: boolean): void {
  if ((el as Dict)._lemuCount || reduce) return;
  (el as Dict)._lemuCount = true;
  const text = el.textContent || "";
  const c = parseCount(text);
  if (!c || !c.value) return;
  // Screen readers get the final value, not every step.
  el.setAttribute("aria-label", text);
  el.textContent = formatCount(c, 0);
  observe(el, () => {
    const start = Date.now();
    const duration = 1600;
    const step = () => {
      const t = Math.min(1, (Date.now() - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = t < 1 ? formatCount(c, c.value * eased) : text;
      if (t < 1) (w.requestAnimationFrame || ((f: () => void) => setTimeout(f, 16)))(step);
    };
    step();
  });
}

function carousel(box: HTMLElement, reduce: boolean): void {
  if ((box as Dict)._lemuCarousel) return;
  (box as Dict)._lemuCarousel = true;
  const track = box.querySelector(".lp-track") as HTMLElement | null;
  if (!track || track.children.length < 2) return;
  const doc = box.ownerDocument || d;
  const stepSize = () => {
    const first = track.children[0] as HTMLElement;
    const gap = parseFloat(safe(() => w.getComputedStyle(track).columnGap) || "0") || 0;
    return (first.getBoundingClientRect().width || track.clientWidth) + gap;
  };
  const atEnd = () => track.scrollLeft + track.clientWidth >= track.scrollWidth - 4;
  const go = (dir: 1 | -1) => {
    if (dir === 1 && atEnd()) track.scrollTo({ left: 0 });
    else track.scrollBy({ left: dir * stepSize() });
  };

  const nav = doc.createElement("div");
  nav.className = "lp-car-nav";
  const button = (label: string, text: string, dir: 1 | -1) => {
    const b = doc.createElement("button");
    b.type = "button";
    b.className = "lp-car-btn";
    b.setAttribute("aria-label", label);
    b.textContent = text;
    b.addEventListener("click", () => {
      stop();
      go(dir);
    });
    nav.appendChild(b);
    return b;
  };
  const prev = button("Previous", "‹", -1);
  const next = button("Next", "›", 1);
  box.appendChild(nav);
  const update = () => {
    prev.disabled = track.scrollLeft <= 4;
    next.disabled = atEnd() && !timer;
    nav.hidden = track.scrollWidth <= track.clientWidth + 4;
  };
  track.addEventListener("scroll", update, { passive: true });
  track.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      stop();
      go(e.key === "ArrowRight" ? 1 : -1);
    }
  });

  let timer: ReturnType<typeof setInterval> | null = null;
  const stop = () => {
    if (timer) clearInterval(timer);
    timer = null;
    update();
  };
  const seconds = Number(box.getAttribute("data-autoplay") || 0);
  if (seconds >= 2 && !reduce) {
    timer = setInterval(() => {
      if (!(doc as Dict).hidden) go(1);
    }, seconds * 1000);
    // Any touch, hover or focus hands control to the visitor for good.
    ["pointerdown", "touchstart", "mouseenter", "focusin", "wheel"].forEach((type) =>
      box.addEventListener(type, stop, { passive: true, once: true })
    );
  }
  update();
}
