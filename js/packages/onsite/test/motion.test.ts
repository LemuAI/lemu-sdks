import { afterEach, describe, expect, it, vi } from "vitest";

import { formatCount, motion, parseCount } from "../src/motion";

afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("count-up values", () => {
  it.each([
    ["10,000+", "", 10000, "+", 0, "en-US"],
    ["1,00,000 orders", "", 100000, " orders", 0, "en-IN"],
    ["₹2.5 Cr", "₹", 2.5, " Cr", 1, ""],
    ["98%", "", 98, "%", 0, ""],
    ["4.8/5", "", 4.8, "/5", 1, ""],
  ])("reads %s", (text, before, value, after, decimals, grouping) => {
    expect(parseCount(text)).toEqual({ before, value, after, decimals, grouping });
  });

  it("ignores text without a number", () => {
    expect(parseCount("Free shipping")).toBeNull();
  });

  it("formats steps like the final value", () => {
    expect(formatCount(parseCount("10,000+")!, 2500)).toBe("2,500+");
    expect(formatCount(parseCount("1,00,000")!, 12345)).toBe("12,345");
    expect(formatCount(parseCount("₹2.5 Cr")!, 1.23)).toBe("₹1.2 Cr");
    expect(formatCount(parseCount("4.8/5")!, 0)).toBe("0.0/5");
  });
});

describe("entrance animations", () => {
  it("marks each list item and the heading, staggered, then shows them once visible", () => {
    document.body.innerHTML = `
      <section class="lp-sec lp-anim lp-anim-slide_up"><div class="lp-inner">
        <h2>Why us</h2>
        <div class="lp-grid"><div>a</div><div>b</div><div>c</div></div>
      </div></section>`;
    motion(document);
    const section = document.querySelector("section")!;
    const parts = Array.from(section.querySelectorAll(".lp-a")) as HTMLElement[];
    expect(parts.map((p) => p.textContent)).toEqual(["Why us", "a", "b", "c"]);
    expect(parts.map((p) => p.style.getPropertyValue("--lp-i"))).toEqual(["0", "1", "2", "3"]);
    expect(section.classList.contains("lp-ready")).toBe(true);
    // jsdom has no IntersectionObserver: content is shown straight away.
    expect(section.classList.contains("lp-in")).toBe(true);
    expect((window as unknown as { __lemuMotion?: number }).__lemuMotion).toBe(1);
  });

  it("waits for the section to scroll into view when it can tell", () => {
    let fire: (entries: unknown[]) => void = () => undefined;
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(cb: (entries: unknown[]) => void) {
          fire = cb;
        }
        observe() {}
        unobserve() {}
      }
    );
    document.body.innerHTML = `<section class="lp-anim lp-anim-fade"><div class="lp-inner"><p>Hi</p></div></section>`;
    motion(document);
    const section = document.querySelector("section")!;
    expect(section.classList.contains("lp-in")).toBe(false);
    fire([{ isIntersecting: true, target: section }]);
    expect(section.classList.contains("lp-in")).toBe(true);
  });

  it("leaves content alone for visitors who ask for reduced motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    document.body.innerHTML = `<div class="lp-stats"><strong data-lp-count>10,000+</strong></div>`;
    motion(document);
    expect(document.querySelector("strong")!.textContent).toBe("10,000+");
  });
});

describe("carousels", () => {
  it("adds arrows and stops autoplay once the visitor takes over", () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <div class="lp-carousel" data-autoplay="3"><div class="lp-track"><div>1</div><div>2</div><div>3</div></div></div>`;
    const track = document.querySelector(".lp-track") as HTMLElement;
    const scrollBy = vi.fn();
    Object.assign(track, { scrollBy, scrollTo: vi.fn() });
    Object.defineProperty(track, "scrollWidth", { value: 900 });
    Object.defineProperty(track, "clientWidth", { value: 300 });
    motion(document);
    const buttons = document.querySelectorAll(".lp-car-btn");
    expect(Array.from(buttons).map((b) => b.getAttribute("aria-label"))).toEqual(["Previous", "Next"]);
    vi.advanceTimersByTime(3000);
    expect(scrollBy).toHaveBeenCalledTimes(1);
    document.querySelector(".lp-carousel")!.dispatchEvent(new Event("pointerdown"));
    vi.advanceTimersByTime(9000);
    expect(scrollBy).toHaveBeenCalledTimes(1);
  });
});
