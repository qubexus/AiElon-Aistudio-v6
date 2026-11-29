export type HapticStyle =
  | "light"
  | "medium"
  | "heavy"
  | "selection"
  | "submit"
  | "success"
  | "warning"
  | "error";

const VIBRATE_PATTERNS: Record<HapticStyle, number[]> = {
  selection: [8],
  light: [10],
  medium: [18],
  heavy: [28],
  submit: [14, 28, 12],
  success: [12, 36, 20],
  warning: [20, 45, 20],
  error: [28, 45, 28, 45, 28],
};

interface NativeHapticsPlugin {
  impact?: (opts: { style: "LIGHT" | "MEDIUM" | "HEAVY" }) => Promise<void> | void;
  notification?: (opts: { type: "SUCCESS" | "WARNING" | "ERROR" }) => Promise<void> | void;
  selectionChanged?: () => Promise<void> | void;
}

const VALID_STYLES = new Set<string>([
  "light",
  "medium",
  "heavy",
  "selection",
  "submit",
  "success",
  "warning",
  "error",
]);

let lastHapticTimestamp = 0;
const HAPTIC_COOLDOWN_MS = 35;

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function getNativeHapticsPlugin(): NativeHapticsPlugin | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    Capacitor?: { Plugins?: { Haptics?: NativeHapticsPlugin } };
  };
  return win.Capacitor?.Plugins?.Haptics ?? null;
}

export function isHapticsSupported(): boolean {
  if (typeof window === "undefined") return false;
  if (getNativeHapticsPlugin()) return true;
  return typeof navigator !== "undefined" && typeof navigator.vibrate === "function";
}

/**
 * Triggers tactile haptic feedback using the native Haptics plugin when available,
 * falling back cleanly to the Web Vibration API (`navigator.vibrate`).
 */
export function triggerHaptic(style: HapticStyle = "light"): void {
  if (typeof window === "undefined" || prefersReducedMotion()) return;

  const now = Date.now();
  if (now - lastHapticTimestamp < HAPTIC_COOLDOWN_MS) return;
  lastHapticTimestamp = now;

  try {
    const nativeHaptics = getNativeHapticsPlugin();
    if (nativeHaptics) {
      if (style === "selection" && nativeHaptics.selectionChanged) {
        void nativeHaptics.selectionChanged();
        return;
      }
      if (
        (style === "success" || style === "warning" || style === "error") &&
        nativeHaptics.notification
      ) {
        void nativeHaptics.notification({
          type: style.toUpperCase() as "SUCCESS" | "WARNING" | "ERROR",
        });
        return;
      }
      if (nativeHaptics.impact) {
        const impactMap: Record<HapticStyle, "LIGHT" | "MEDIUM" | "HEAVY"> = {
          selection: "LIGHT",
          light: "LIGHT",
          medium: "MEDIUM",
          submit: "MEDIUM",
          heavy: "HEAVY",
          success: "MEDIUM",
          warning: "MEDIUM",
          error: "HEAVY",
        };
        void nativeHaptics.impact({ style: impactMap[style] });
        return;
      }
    }

    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(VIBRATE_PATTERNS[style]);
    }
  } catch {
    // Gracefully ignore when blocked by browser autoplay/user-gesture policies
  }
}

/**
 * Attaches a single delegated click listener so buttons, tabs, and interactive controls
 * automatically provide light tactile feedback on mobile devices without double-firing
 * when an action handler triggers a semantic haptic pattern.
 */
export function attachGlobalButtonHaptics(): () => void {
  if (typeof document === "undefined") return () => {};

  const handleInteractiveClick = (event: MouseEvent) => {
    const target = event.target as HTMLElement | null;
    if (!target || typeof target.closest !== "function") return;

    const interactiveEl = target.closest<HTMLElement>(
      'button, [role="button"], [role="tab"], a[href]'
    );
    if (!interactiveEl) return;

    if (
      (interactiveEl as HTMLButtonElement).disabled ||
      interactiveEl.getAttribute("aria-disabled") === "true"
    ) {
      return;
    }

    const explicitStyle = interactiveEl.getAttribute("data-haptic");
    if (explicitStyle === "none") return;

    if (explicitStyle && VALID_STYLES.has(explicitStyle)) {
      triggerHaptic(explicitStyle as HapticStyle);
      return;
    }

    const role = interactiveEl.getAttribute("role");
    const isToggle =
      role === "tab" ||
      interactiveEl.hasAttribute("aria-pressed") ||
      interactiveEl.hasAttribute("aria-checked") ||
      interactiveEl.hasAttribute("aria-selected");

    triggerHaptic(isToggle ? "selection" : "light");
  };

  document.addEventListener("click", handleInteractiveClick, { passive: true });
  return () => {
    document.removeEventListener("click", handleInteractiveClick);
  };
}
