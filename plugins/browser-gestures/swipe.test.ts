// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { attachSwipeBack, resetSwipeBackState } from "./swipe";

function wheel(target: Element, deltaX: number, cancelable: boolean, deltaY = 0) {
  target.dispatchEvent(new WheelEvent("wheel", { deltaX, deltaY, cancelable, bubbles: true }));
}

describe("attachSwipeBack", () => {
  afterEach(() => {
    resetSwipeBackState();
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  function setup() {
    const area = document.createElement("div");
    const outside = document.createElement("div");
    document.body.append(area, outside);
    const onBack = vi.fn();
    const dispose = attachSwipeBack(document, { area: () => area, onBack });
    return { area, outside, onBack, dispose };
  }

  it("goes back when a swipe right runs past the threshold into momentum", () => {
    vi.useFakeTimers();
    const { area, onBack, dispose } = setup();
    vi.advanceTimersByTime(500);
    wheel(area, -12, true);
    for (let i = 0; i < 25; i++) {
      vi.advanceTimersByTime(8);
      wheel(area, -10, false);
    }
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-swipe-back-indicator]")).not.toBeNull();
    dispose();
    expect(document.querySelector("[data-swipe-back-indicator]")).toBeNull();
  });

  it("goes back after the fingers rest with the arrow fully out", () => {
    vi.useFakeTimers();
    const { area, onBack } = setup();
    vi.advanceTimersByTime(500);
    // Still accelerating (no momentum yet) and short of the "far" mark.
    [30, 35, 40, 45, 50, 55].forEach((d, i) => {
      if (i) vi.advanceTimersByTime(8);
      wheel(area, -d, i === 0, 1);
    });
    expect(onBack).not.toHaveBeenCalled();
    vi.advanceTimersByTime(700);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("keeps one swipe when every streamed event is marked cancelable", () => {
    vi.useFakeTimers();
    const { area, onBack } = setup();
    vi.advanceTimersByTime(500);
    for (let i = 0; i < 26; i++) {
      wheel(area, -10, true);
      vi.advanceTimersByTime(10);
    }
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("starts a swipe after a pause even when no wheel event is cancelable", () => {
    vi.useFakeTimers();
    const { area, onBack } = setup();
    for (let i = 0; i < 25; i++) {
      wheel(area, -10, false);
      vi.advanceTimersByTime(8);
    }
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("goes back one step per swipe: the next screen ignores the same gesture's momentum", () => {
    vi.useFakeTimers();
    const first = document.createElement("div");
    const second = document.createElement("div");
    document.body.append(first, second);
    const backFromThread = vi.fn();
    const backFromProject = vi.fn();
    const dispose = attachSwipeBack(document, { area: () => first, onBack: backFromThread });
    vi.advanceTimersByTime(500);
    wheel(first, -12, true);
    for (let i = 0; i < 20; i++) {
      vi.advanceTimersByTime(8);
      wheel(first, -10, false);
    }
    expect(backFromThread).toHaveBeenCalledTimes(1);
    // The thread screen goes away and the project's New thread screen starts listening mid-momentum.
    dispose();
    attachSwipeBack(document, { area: () => second, onBack: backFromProject });
    for (let i = 0; i < 40; i++) {
      vi.advanceTimersByTime(8);
      wheel(second, -10, i % 7 === 0);
    }
    vi.advanceTimersByTime(1000);
    expect(backFromProject).not.toHaveBeenCalled();
    // A new swipe after the trackpad went quiet goes back again.
    wheel(second, -12, true);
    for (let i = 0; i < 20; i++) {
      vi.advanceTimersByTime(8);
      wheel(second, -10, false);
    }
    expect(backFromProject).toHaveBeenCalledTimes(1);
  });

  it("goes back as soon as momentum with a little vertical drift begins past the threshold", () => {
    vi.useFakeTimers();
    const { area, onBack } = setup();
    vi.advanceTimersByTime(500);
    [20, 30, 40, 50].forEach((d, i) => {
      if (i) vi.advanceTimersByTime(8);
      wheel(area, -d, i === 0, 2);
    });
    expect(onBack).not.toHaveBeenCalled();
    [38, 30, 24].forEach(d => {
      vi.advanceTimersByTime(8);
      wheel(area, -d, false, 3);
    });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("goes back at once when pulled far past the threshold", () => {
    vi.useFakeTimers();
    const { area, onBack } = setup();
    vi.advanceTimersByTime(500);
    [40, 60, 80, 90].forEach((d, i) => {
      if (i) vi.advanceTimersByTime(8);
      wheel(area, -d, i === 0);
    });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("cancels a short swipe and ignores vertical scrolls, swipes left and swipes outside the area", () => {
    vi.useFakeTimers();
    const { area, outside, onBack } = setup();
    wheel(area, -20, true);
    wheel(area, -20, false, 1);
    vi.advanceTimersByTime(400);
    wheel(area, -2, true, 30);
    for (let i = 0; i < 25; i++) wheel(area, -10, false, 20);
    wheel(area, 12, true);
    for (let i = 0; i < 25; i++) wheel(area, 10, false);
    wheel(outside, -12, true);
    for (let i = 0; i < 25; i++) wheel(outside, -10, false);
    vi.advanceTimersByTime(1000);
    expect(onBack).not.toHaveBeenCalled();
  });
});

describe("attachSwipeBack when there is nowhere to go back", () => {
  afterEach(() => {
    resetSwipeBackState();
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  it("ignores the swipe and shows no arrow", () => {
    vi.useFakeTimers();
    const area = document.createElement("div");
    document.body.append(area);
    const onBack = vi.fn();
    const dispose = attachSwipeBack(document, { area: () => area, onBack, enabled: () => false });
    vi.advanceTimersByTime(500);
    wheel(area, -12, true);
    for (let i = 0; i < 30; i++) wheel(area, -20, false);
    vi.advanceTimersByTime(1000);
    expect(onBack).not.toHaveBeenCalled();
    expect(document.querySelector("[data-swipe-back-indicator]")).toBeNull();
    dispose();
  });
});

describe("attachSwipeBack forward", () => {
  afterEach(() => {
    resetSwipeBackState();
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  function run(area: Element, dx: number) {
    vi.advanceTimersByTime(500);
    wheel(area, dx * 0.6, true);
    for (let i = 0; i < 25; i++) wheel(area, dx, false);
    vi.advanceTimersByTime(1000);
  }

  it("goes forward on a swipe left, with the arrow on the right edge", () => {
    vi.useFakeTimers();
    const area = document.createElement("div");
    document.body.append(area);
    const onBack = vi.fn();
    const onForward = vi.fn();
    const dispose = attachSwipeBack(document, { area: () => area, onBack, onForward });
    vi.advanceTimersByTime(500);
    wheel(area, 12, true);
    for (let i = 0; i < 6; i++) wheel(area, 20, false);
    const arrow = document.querySelector<HTMLElement>("[data-swipe-back-indicator]");
    expect(arrow?.dataset.direction).toBe("forward");
    expect(arrow?.style.left).toBe("auto");
    for (let i = 0; i < 20; i++) wheel(area, 20, false);
    vi.advanceTimersByTime(1000);
    expect(onForward).toHaveBeenCalledTimes(1);
    expect(onBack).not.toHaveBeenCalled();
    dispose();
  });

  it("asks enabled() for the swipe's own direction", () => {
    vi.useFakeTimers();
    const area = document.createElement("div");
    document.body.append(area);
    const onBack = vi.fn();
    const onForward = vi.fn();
    const enabled = vi.fn((d: string) => d === "back");
    const dispose = attachSwipeBack(document, { area: () => area, onBack, onForward, enabled });
    run(area, 20);
    expect(onForward).not.toHaveBeenCalled();
    expect(enabled).toHaveBeenLastCalledWith("forward");
    vi.advanceTimersByTime(1000);
    run(area, -20);
    expect(onBack).toHaveBeenCalledTimes(1);
    dispose();
  });
});

describe("attachSwipeBack follow-up swipes", () => {
  afterEach(() => {
    resetSwipeBackState();
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  it("takes a quick second swipe that starts while the first one's momentum still streams", () => {
    vi.useFakeTimers();
    const area = document.createElement("div");
    document.body.append(area);
    const onBack = vi.fn();
    const dispose = attachSwipeBack(document, { area: () => area, onBack });
    const step = (dx: number, cancelable = false, ms = 16) => { vi.advanceTimersByTime(ms); wheel(area, dx, cancelable); };
    step(-12, true, 500);
    for (let i = 0; i < 12; i++) step(-20);
    expect(onBack).toHaveBeenCalledTimes(1);
    // A second and a half of momentum, which must not count as a swipe...
    for (let i = 0; i < 90; i++) step(-Math.max(1, 20 - i / 5));
    expect(onBack).toHaveBeenCalledTimes(1);
    // ...then the fingers land again after a short pause and swipe once more.
    step(-12, true, 130);
    for (let i = 0; i < 12; i++) step(-20);
    expect(onBack).toHaveBeenCalledTimes(2);
    dispose();
  });
});
