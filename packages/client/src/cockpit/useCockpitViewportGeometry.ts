import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";

interface CockpitViewportSnapshot {
  height: number | null;
  keyboardOpen: boolean;
  offsetTop: number;
}

interface CockpitViewportBaseline {
  /** The baseline holds for one width; rotating the phone starts anew. */
  innerWidth: number;
  /** Keyboard-free visible height at this width. */
  visualHeight: number;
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
    !["button", "checkbox", "color", "file", "image", "radio", "range"]
      .concat(["reset", "submit"])
      .includes(active.type)
  );
}

export interface CockpitViewportGeometry {
  keyboardOpen: boolean;
  style: CSSProperties;
}

function readViewport(
  baselineRef: { current: CockpitViewportBaseline | null },
  wasOpen: boolean,
): CockpitViewportSnapshot {
  if (typeof window === "undefined" || !window.visualViewport) {
    return { height: null, keyboardOpen: false, offsetTop: 0 };
  }
  const viewport = window.visualViewport;
  const visualHeight = Math.max(0, viewport.height);
  const innerHeight = Math.max(0, window.innerHeight);
  const innerWidth = Math.max(0, window.innerWidth);
  const baseline = baselineRef.current;
  const typing = editableHasFocus();
  // The baseline is keyed by width, not by the layout height: with the
  // page's `interactive-widget=resizes-content` the keyboard shrinks the
  // layout viewport too, and a baseline reset on every height change never
  // saw the keyboard at all (Joscha 01.12.2026). Without a focused field no
  // keyboard can be up, so the current height is the new baseline; that also
  // absorbs window resizes and the browser bar coming and going.
  let keyboardOpen: boolean;
  if (!typing) {
    baselineRef.current = { innerWidth, visualHeight };
    keyboardOpen = false;
  } else if (!baseline || baseline.innerWidth !== innerWidth) {
    // Rotated while typing: the first height at the new width may already
    // be keyboard-short, so keep the state until focus leaves.
    keyboardOpen = wasOpen;
    if (!wasOpen) baselineRef.current = { innerWidth, visualHeight };
  } else if (viewport.scale > 1.01) {
    // Pinch zoom shrinks the visible height too; it is not a keyboard.
    keyboardOpen = wasOpen;
  } else {
    if (visualHeight > baseline.visualHeight) {
      baseline.visualHeight = visualHeight;
    }
    keyboardOpen = baseline.visualHeight - visualHeight > 120;
  }
  const initialBrowserInset = !keyboardOpen && innerHeight - visualHeight > 120;
  return {
    height: initialBrowserInset ? innerHeight : visualHeight,
    keyboardOpen,
    offsetTop: Math.max(0, viewport.offsetTop),
  };
}

export function useCockpitViewportGeometry(): CockpitViewportGeometry {
  const baselineRef = useRef<CockpitViewportBaseline | null>(null);
  const [snapshot, setSnapshot] = useState(() =>
    readViewport(baselineRef, false),
  );

  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    let frame: number | null = null;
    const update = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = null;
        setSnapshot((current) =>
          readViewport(baselineRef, current.keyboardOpen),
        );
      });
    };
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    update();
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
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
