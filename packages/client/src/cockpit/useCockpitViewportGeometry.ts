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
  /** Keyboard-free visible height at this width. */
  baseline: number;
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
  // Zoom shrinks the visible height but not the layout height.
  const fresh = {
    width: m.innerWidth,
    baseline: m.zoomed ? m.innerHeight : m.visualHeight,
    open: false,
  };
  if (!previous) return fresh;
  if (m.zoomed) return previous;
  if (!m.typing) {
    // Without a focused field no keyboard can stay up, so the current height
    // becomes the baseline; that absorbs window resizes and the browser bar.
    // Right after an open keyboard, keep the baseline one more reading: focus
    // may only be moving to the next field while the keyboard stays.
    return previous.open && previous.width === m.innerWidth
      ? { ...previous, open: false }
      : fresh;
  }
  // A rotation starts over as closed: the first height at the new width
  // cannot tell a keyboard from the new orientation, and a bottom bar that
  // briefly returns is harmless where one stuck hidden is not.
  if (m.innerWidth !== previous.width) return fresh;
  const baseline = Math.max(previous.baseline, m.visualHeight);
  return {
    width: m.innerWidth,
    baseline,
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
    // Start the tracker before the first paint, so a keyboard that is
    // already rising by the first frame is measured against the full height.
    const initial = measureViewport();
    if (initial && !trackerRef.current) {
      trackerRef.current = nextKeyboardTracker(null, {
        ...initial,
        typing: false,
      });
    }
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
