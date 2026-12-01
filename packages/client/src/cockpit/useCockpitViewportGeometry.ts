import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";

interface CockpitViewportSnapshot {
  height: number | null;
  keyboardOpen: boolean;
  offsetTop: number;
}

/** One reading of the viewport, taken in an animation frame. */
export interface CockpitViewportMeasurement {
  innerHeight: number;
  innerWidth: number;
  offsetTop: number;
  /** A text field has focus; only then can an on-screen keyboard be up. */
  typing: boolean;
  visualHeight: number;
  /** Pinch zoom shrinks the visible height too; it is not a keyboard. */
  zoomed: boolean;
}

/** What the keyboard detection remembers between readings. */
export interface CockpitKeyboardTracker {
  /** Readings at another width (rotation) start a new baseline. */
  width: number;
  /** Keyboard-free visible height at this width; null while unknown. */
  baseline: number | null;
  /** Lowest visible height since the baseline became unknown. */
  low: number;
  open: boolean;
}

/** Drops of more than this many pixels are a keyboard, not the URL bar. */
const KEYBOARD_THRESHOLD = 120;

/**
 * Pure keyboard state transition. The baseline is keyed by width, not by the
 * layout height: with the page's `interactive-widget=resizes-content` the
 * keyboard shrinks the layout viewport too, and a baseline reset on every
 * height change never saw the keyboard at all (Joscha 01.12.2026).
 */
export function nextKeyboardTracker(
  previous: CockpitKeyboardTracker | null,
  m: CockpitViewportMeasurement,
): CockpitKeyboardTracker {
  const fresh = {
    width: m.innerWidth,
    baseline: m.visualHeight,
    low: m.visualHeight,
    open: false,
  };
  if (!previous) return fresh;
  // Zoom changes the visible height without a keyboard; keep everything.
  if (m.zoomed) return previous;
  // Without a focused field no keyboard can be up: the current height is the
  // new baseline. That also absorbs window resizes and the browser bar.
  if (!m.typing) return fresh;
  if (m.innerWidth !== previous.width) {
    // Rotated while typing: the first height at the new width may already be
    // keyboard-short, so an open keyboard stays open with an unknown baseline.
    return previous.open ? { ...fresh, baseline: null, open: true } : fresh;
  }
  if (previous.baseline === null) {
    // After a rotation with the keyboard up, a clear rise is its dismissal.
    if (m.visualHeight - previous.low > KEYBOARD_THRESHOLD) return fresh;
    return { ...previous, low: Math.min(previous.low, m.visualHeight) };
  }
  const baseline = Math.max(previous.baseline, m.visualHeight);
  return {
    width: m.innerWidth,
    baseline,
    low: m.visualHeight,
    open: baseline - m.visualHeight > KEYBOARD_THRESHOLD,
  };
}

/** Only a focused text field raises an on-screen keyboard. */
function editableHasFocus(): boolean {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return false;
  if (active.isContentEditable || active instanceof HTMLTextAreaElement) {
    return true;
  }
  return (
    active instanceof HTMLInputElement &&
    ![
      "button",
      "checkbox",
      "color",
      "file",
      "image",
      "radio",
      "range",
      "reset",
      "submit",
    ].includes(active.type)
  );
}

function measureViewport(): CockpitViewportMeasurement | null {
  if (typeof window === "undefined" || !window.visualViewport) return null;
  const viewport = window.visualViewport;
  return {
    innerHeight: Math.max(0, window.innerHeight),
    innerWidth: Math.max(0, window.innerWidth),
    offsetTop: Math.max(0, viewport.offsetTop),
    typing: editableHasFocus(),
    visualHeight: Math.max(0, viewport.height),
    zoomed: (viewport.scale ?? 1) > 1.01,
  };
}

function snapshotFor(
  m: CockpitViewportMeasurement | null,
  tracker: CockpitKeyboardTracker | null,
): CockpitViewportSnapshot {
  if (!m) return { height: null, keyboardOpen: false, offsetTop: 0 };
  const keyboardOpen = tracker?.open ?? false;
  // Some mobile browsers and capture environments report a much smaller
  // visible height at load; without a keyboard the shell fills the layout.
  const initialBrowserInset =
    !keyboardOpen && m.innerHeight - m.visualHeight > KEYBOARD_THRESHOLD;
  return {
    height: initialBrowserInset ? m.innerHeight : m.visualHeight,
    keyboardOpen,
    offsetTop: m.offsetTop,
  };
}

export function useCockpitViewportGeometry(): CockpitViewportGeometry {
  const trackerRef = useRef<CockpitKeyboardTracker | null>(null);
  // The first frame below starts the tracker; the initial render only needs
  // a keyboard-free reading.
  const [snapshot, setSnapshot] = useState(() => {
    const m = measureViewport();
    return snapshotFor(m, m ? nextKeyboardTracker(null, m) : null);
  });

  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    let frame: number | null = null;
    // Measure and advance the tracker in the frame itself, then hand React a
    // plain value: an updater would read focus whenever React runs it.
    const update = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = null;
        const m = measureViewport();
        if (!m) return;
        const tracker = nextKeyboardTracker(trackerRef.current, m);
        trackerRef.current = tracker;
        setSnapshot(snapshotFor(m, tracker));
      });
    };
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    update();
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, []);

  return {
    keyboardOpen: snapshot.keyboardOpen,
    style: {
      "--cockpit-viewport-height":
        snapshot.height !== null ? `${snapshot.height}px` : "100dvh",
      "--cockpit-viewport-offset-top": `${snapshot.offsetTop}px`,
    } as CSSProperties,
  };
}

export interface CockpitViewportGeometry {
  keyboardOpen: boolean;
  style: CSSProperties;
}
