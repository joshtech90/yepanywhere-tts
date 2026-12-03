import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useRef,
} from "react";

export interface LongPressPoint {
  x: number;
  y: number;
}

export interface CockpitLongPressHandlers {
  onPointerDown: (event: PointerEvent) => void;
  onPointerMove: (event: PointerEvent) => void;
  onPointerUp: (event: PointerEvent) => void;
  onPointerCancel: (event: PointerEvent) => void;
  onPointerLeave: (event: PointerEvent) => void;
  onClickCapture: (event: MouseEvent) => void;
  onKeyDownCapture: (event: KeyboardEvent) => void;
}

export function useCockpitLongPress(
  onLongPress: (point: LongPressPoint) => void,
  delayMs = 500,
  {
    mouseDelayMs,
    enabled = true,
  }: { mouseDelayMs?: number; enabled?: boolean } = {},
): CockpitLongPressHandlers {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startPointRef = useRef<LongPressPoint | null>(null);
  const shouldSwallowClickRef = useRef(false);
  const onLongPressRef = useRef(onLongPress);
  onLongPressRef.current = onLongPress;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // Clean timers on component unmount
  useEffect(() => {
    return () => {
      clearTimer();
    };
  }, [clearTimer]);

  const onPointerDown = useCallback(
    (event: PointerEvent) => {
      shouldSwallowClickRef.current = false;
      clearTimer();
      const delay =
        event.pointerType === "touch" || event.pointerType === "pen"
          ? delayMs
          : mouseDelayMs;
      if (!enabled || event.button > 0 || delay === undefined) return;
      const point = { x: event.clientX, y: event.clientY };
      startPointRef.current = point;

      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        shouldSwallowClickRef.current = true;
        try {
          navigator.vibrate?.(10);
        } catch {
          // Ignore vibration failures if unsupported or blocked by browser permissions
        }
        onLongPressRef.current(point);
      }, delay);
    },
    [clearTimer, delayMs, enabled, mouseDelayMs],
  );

  const onPointerMove = useCallback(
    (event: PointerEvent) => {
      if (timerRef.current === null || startPointRef.current === null) {
        return;
      }
      const dx = event.clientX - startPointRef.current.x;
      const dy = event.clientY - startPointRef.current.y;
      // Cancel gesture if touch movement exceeds 10px threshold
      if (Math.hypot(dx, dy) > 10) {
        clearTimer();
        startPointRef.current = null;
      }
    },
    [clearTimer],
  );

  const onPointerUp = useCallback(() => {
    clearTimer();
    startPointRef.current = null;
  }, [clearTimer]);

  const onPointerCancel = useCallback(() => {
    clearTimer();
    startPointRef.current = null;
  }, [clearTimer]);

  const onPointerLeave = useCallback(() => {
    clearTimer();
    startPointRef.current = null;
  }, [clearTimer]);

  const onClickCapture = useCallback((event: MouseEvent) => {
    // Swallow the following click so row link does not navigate after long press
    if (shouldSwallowClickRef.current) {
      shouldSwallowClickRef.current = false;
      event.preventDefault();
      event.stopPropagation();
    }
  }, []);

  const onKeyDownCapture = useCallback((event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      shouldSwallowClickRef.current = false;
    }
  }, []);

  return {
    onKeyDownCapture,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onPointerLeave,
    onClickCapture,
  };
}
