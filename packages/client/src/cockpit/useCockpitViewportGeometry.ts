import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";

interface CockpitViewportSnapshot {
  height: number | null;
  keyboardOpen: boolean;
  offsetTop: number;
}

interface CockpitViewportBaseline {
  /** The baseline holds for one width; rotating the phone starts anew. */
  innerWidth: number;
  /** Tallest visible height seen at this width: the keyboard-free height. */
  visualHeight: number;
}

export interface CockpitViewportGeometry {
  keyboardOpen: boolean;
  style: CSSProperties;
}

function readViewport(baselineRef: {
  current: CockpitViewportBaseline | null;
}): CockpitViewportSnapshot {
  if (typeof window === "undefined" || !window.visualViewport) {
    return { height: null, keyboardOpen: false, offsetTop: 0 };
  }
  const viewport = window.visualViewport;
  const visualHeight = Math.max(0, viewport.height);
  const innerHeight = Math.max(0, window.innerHeight);
  const innerWidth = Math.max(0, window.innerWidth);
  const baseline = baselineRef.current;
  // Keyed by width, not by the layout height: with the page's
  // `interactive-widget=resizes-content` the keyboard shrinks the layout
  // viewport too, and a baseline reset on every height change never saw the
  // keyboard at all (Joscha 01.12.2026).
  if (!baseline || baseline.innerWidth !== innerWidth) {
    baselineRef.current = { innerWidth, visualHeight };
  } else if (visualHeight > baseline.visualHeight) {
    baseline.visualHeight = visualHeight;
  }
  const currentBaseline = baselineRef.current;
  const keyboardOpen = currentBaseline
    ? currentBaseline.visualHeight - visualHeight > 120
    : false;
  const initialBrowserInset = !keyboardOpen && innerHeight - visualHeight > 120;
  return {
    height: initialBrowserInset ? innerHeight : visualHeight,
    keyboardOpen,
    offsetTop: Math.max(0, viewport.offsetTop),
  };
}

export function useCockpitViewportGeometry(): CockpitViewportGeometry {
  const baselineRef = useRef<CockpitViewportBaseline | null>(null);
  const [snapshot, setSnapshot] = useState(() => readViewport(baselineRef));

  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    let frame: number | null = null;
    const update = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = null;
        setSnapshot(readViewport(baselineRef));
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
