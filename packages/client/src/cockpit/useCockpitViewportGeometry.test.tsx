import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type CockpitKeyboardTracker,
  type CockpitViewportMeasurement,
  nextKeyboardTracker,
  useCockpitViewportGeometry,
} from "./useCockpitViewportGeometry";

const originalInnerHeight = Object.getOwnPropertyDescriptor(
  window,
  "innerHeight",
);
const originalVisualViewport = Object.getOwnPropertyDescriptor(
  window,
  "visualViewport",
);

function Fixture() {
  const viewport = useCockpitViewportGeometry();
  return (
    <main
      data-keyboard={viewport.keyboardOpen ? "open" : "closed"}
      style={viewport.style}
    >
      <textarea aria-label="draft" />
    </main>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  if (originalVisualViewport) {
    Object.defineProperty(window, "visualViewport", originalVisualViewport);
  } else {
    Reflect.deleteProperty(window, "visualViewport");
  }
  if (originalInnerHeight) {
    Object.defineProperty(window, "innerHeight", originalInnerHeight);
  } else {
    Reflect.deleteProperty(window, "innerHeight");
  }
});

describe("Cockpit visual viewport geometry", () => {
  it("does not mistake the initial mobile browser viewport for an open keyboard", () => {
    const viewport = new EventTarget();
    Object.defineProperties(viewport, {
      height: { configurable: true, value: 669 },
      offsetTop: { configurable: true, value: 0 },
    });
    Object.defineProperty(window, "visualViewport", {
      configurable: true,
      value: viewport as VisualViewport,
    });
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 812,
    });
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn(() => 1),
    );
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const view = render(<Fixture />);
    const root = view.container.querySelector("main");

    expect(root?.style.getPropertyValue("--cockpit-viewport-height")).toBe(
      "812px",
    );
    expect(root?.getAttribute("data-keyboard")).toBe("closed");
  });

  it("tracks an Android/iOS-like keyboard resize without document geometry", () => {
    let height = 780;
    let offsetTop = 0;
    const viewport = new EventTarget();
    Object.defineProperties(viewport, {
      height: { configurable: true, get: () => height },
      offsetTop: { configurable: true, get: () => offsetTop },
    });
    Object.defineProperty(window, "visualViewport", {
      configurable: true,
      value: viewport as VisualViewport,
    });
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 812,
    });
    let scheduledFrame: FrameRequestCallback | null = null;
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      scheduledFrame = callback;
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const view = render(<Fixture />);
    act(() => scheduledFrame?.(0));
    const root = view.container.querySelector("main");
    expect(root?.style.getPropertyValue("--cockpit-viewport-height")).toBe(
      "780px",
    );
    expect(root?.getAttribute("data-keyboard")).toBe("closed");

    view.getByLabelText("draft").focus();
    height = 500;
    offsetTop = 12;
    act(() => {
      viewport.dispatchEvent(new Event("resize"));
      scheduledFrame?.(1);
    });

    expect(root?.style.getPropertyValue("--cockpit-viewport-height")).toBe(
      "500px",
    );
    expect(root?.style.getPropertyValue("--cockpit-viewport-offset-top")).toBe(
      "12px",
    );
    expect(root?.getAttribute("data-keyboard")).toBe("open");
  });

  it("sees the keyboard when it also shrinks the layout viewport", () => {
    let height = 750;
    const viewport = new EventTarget();
    Object.defineProperties(viewport, {
      height: { configurable: true, get: () => height },
      offsetTop: { configurable: true, value: 0 },
    });
    Object.defineProperty(window, "visualViewport", {
      configurable: true,
      value: viewport as VisualViewport,
    });
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      get: () => height,
    });
    let scheduledFrame: FrameRequestCallback | null = null;
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      scheduledFrame = callback;
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const view = render(<Fixture />);
    act(() => scheduledFrame?.(0));
    const root = view.container.querySelector("main");
    expect(root?.getAttribute("data-keyboard")).toBe("closed");

    // interactive-widget=resizes-content: both heights drop together.
    view.getByLabelText("draft").focus();
    height = 497;
    act(() => {
      window.dispatchEvent(new Event("resize"));
      scheduledFrame?.(1);
    });
    expect(root?.getAttribute("data-keyboard")).toBe("open");

    height = 750;
    act(() => {
      window.dispatchEvent(new Event("resize"));
      scheduledFrame?.(2);
    });
    expect(root?.getAttribute("data-keyboard")).toBe("closed");
  });

  it("reports a keyboard only for a focused text field", () => {
    let height = 812;
    const width = 390;
    const viewport = new EventTarget();
    Object.defineProperties(viewport, {
      height: { configurable: true, get: () => height },
      offsetTop: { configurable: true, value: 0 },
    });
    Object.defineProperty(window, "visualViewport", {
      configurable: true,
      value: viewport as VisualViewport,
    });
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      get: () => height,
    });
    const originalWidth = Object.getOwnPropertyDescriptor(window, "innerWidth");
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      get: () => width,
    });
    let scheduledFrame: FrameRequestCallback | null = null;
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      scheduledFrame = callback;
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const resize = (frame: number) =>
      act(() => {
        window.dispatchEvent(new Event("resize"));
        scheduledFrame?.(frame);
      });

    try {
      const view = render(<Fixture />);
      act(() => scheduledFrame?.(0));
      const root = view.container.querySelector("main");

      // A shorter browser window is not a keyboard, and growing back a bit
      // must not leave a stale "open" behind.
      height = 620;
      resize(1);
      expect(root?.getAttribute("data-keyboard")).toBe("closed");
      height = 676;
      resize(2);
      expect(root?.getAttribute("data-keyboard")).toBe("closed");

      // Typing opens it; leaving the field lets the keyboard go.
      const draft = view.getByLabelText("draft");
      draft.focus();
      height = 540;
      resize(3);
      expect(root?.getAttribute("data-keyboard")).toBe("open");
      draft.blur();
      height = 676;
      resize(4);
      expect(root?.getAttribute("data-keyboard")).toBe("closed");
    } finally {
      if (originalWidth)
        Object.defineProperty(window, "innerWidth", originalWidth);
    }
  });
});

describe("Cockpit keyboard state transitions", () => {
  const reading = (
    visualHeight: number,
    extra: Partial<CockpitViewportMeasurement> = {},
  ): CockpitViewportMeasurement => ({
    innerHeight: visualHeight,
    innerWidth: 390,
    offsetTop: 0,
    typing: true,
    visualHeight,
    zoomed: false,
    ...extra,
  });
  const run = (
    readings: CockpitViewportMeasurement[],
  ): CockpitKeyboardTracker | null =>
    readings.reduce<CockpitKeyboardTracker | null>(
      (tracker, m) => nextKeyboardTracker(tracker, m),
      null,
    );

  it("takes a shorter window as the new baseline while nothing has focus", () => {
    // 812 -> 600 without focus, then focus and a 40 px browser-bar change:
    // against the old 812 baseline this would read as a keyboard.
    const tracker = run([
      reading(812, { typing: false }),
      reading(600, { typing: false }),
      reading(560),
    ]);
    expect(tracker?.open).toBe(false);
  });

  it("starts over as closed after a rotation", () => {
    const rotated = run([
      reading(812, { typing: false }),
      reading(400),
      reading(180, { innerWidth: 844 }),
    ]);
    expect(rotated?.open).toBe(false);
    expect(rotated?.baseline).toBe(180);
  });

  it("keeps the keyboard open when focus moves between fields", () => {
    // blur, one frame without focus, then the next field takes focus while
    // the keyboard stays up.
    const tracker = run([
      reading(812, { typing: false }),
      reading(450),
      reading(450, { typing: false }),
      reading(450),
    ]);
    expect(tracker?.open).toBe(true);
  });

  it("keeps the keyboard-free baseline through pinch zoom", () => {
    const tracker = run([
      reading(800, { typing: false }),
      reading(400, { typing: false, zoomed: true }),
      reading(480),
    ]);
    expect(tracker?.baseline).toBe(800);
    expect(tracker?.open).toBe(true);
  });

  it("seeds the baseline from the layout height when it starts zoomed", () => {
    const tracker = run([
      reading(400, { innerHeight: 800, typing: false, zoomed: true }),
      reading(480),
    ]);
    expect(tracker?.baseline).toBe(800);
    expect(tracker?.open).toBe(true);
  });
});
