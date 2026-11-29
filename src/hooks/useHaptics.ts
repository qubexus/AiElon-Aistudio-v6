import { useCallback, useEffect, useMemo, type RefObject } from "react";
import {
  attachGlobalButtonHaptics,
  isHapticsSupported,
  triggerHaptic,
  type HapticStyle,
} from "../utils/haptics";

export interface UseHapticsOptions {
  /** When true, attaches delegated click haptics across the entire document */
  bindGlobal?: boolean;
  /** Optional container ref to attach delegated button-press haptics scoped to a subtree */
  containerRef?: RefObject<HTMLElement | null>;
}

/**
 * Reusable React hook providing short, distinct tactile haptic vibrations
 * for button presses, selections, and chat message submissions on mobile devices.
 */
export function useHaptics(options: UseHapticsOptions = {}) {
  const { bindGlobal = false, containerRef } = options;

  useEffect(() => {
    if (!bindGlobal) return;
    return attachGlobalButtonHaptics();
  }, [bindGlobal]);

  useEffect(() => {
    const el = containerRef?.current;
    if (!el || bindGlobal) return;

    const handleContainerClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target || typeof target.closest !== "function") return;
      const btn = target.closest<HTMLElement>('button, [role="button"], [role="tab"]');
      if (!btn || (btn as HTMLButtonElement).disabled || btn.getAttribute("aria-disabled") === "true") {
        return;
      }
      const explicit = btn.getAttribute("data-haptic");
      if (explicit === "none") return;
      if (explicit) {
        triggerHaptic(explicit as HapticStyle);
        return;
      }
      triggerHaptic(btn.getAttribute("role") === "tab" ? "selection" : "light");
    };

    el.addEventListener("click", handleContainerClick, { passive: true });
    return () => el.removeEventListener("click", handleContainerClick);
  }, [bindGlobal, containerRef]);

  const trigger = useCallback((style: HapticStyle = "light") => {
    triggerHaptic(style);
  }, []);

  const press = useCallback(() => triggerHaptic("light"), []);
  const select = useCallback(() => triggerHaptic("selection"), []);
  const medium = useCallback(() => triggerHaptic("medium"), []);
  const submit = useCallback(() => triggerHaptic("submit"), []);
  const success = useCallback(() => triggerHaptic("success"), []);
  const warning = useCallback(() => triggerHaptic("warning"), []);
  const error = useCallback(() => triggerHaptic("error"), []);
  const heavy = useCallback(() => triggerHaptic("heavy"), []);

  const withHaptic = useCallback(
    <T extends (...args: any[]) => any>(handler: T, style: HapticStyle = "light") => {
      return (...args: Parameters<T>): ReturnType<T> => {
        triggerHaptic(style);
        return handler(...args);
      };
    },
    []
  );

  const isSupported = useMemo(() => isHapticsSupported(), []);

  return useMemo(
    () => ({
      isSupported,
      trigger,
      press,
      select,
      medium,
      submit,
      success,
      warning,
      error,
      heavy,
      withHaptic,
    }),
    [error, heavy, isSupported, medium, press, select, submit, success, trigger, warning, withHaptic]
  );
}
