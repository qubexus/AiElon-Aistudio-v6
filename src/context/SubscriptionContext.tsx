import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  ReactNode,
} from "react";
import { useAuth } from "./AuthContext";
import {
  fetchSubscriptionStatus,
  PAYMENT_REQUIRED_EVENT,
  SubscriptionStatusResponse,
} from "../services/paymentService";

interface SubscriptionContextType {
  subscriptionLoading: boolean;
  subscriptionActive: boolean;
  subscriptionStatus: string;
  paidUntil: string | null;
  cancelAtPeriodEnd: boolean;
  hasBillingPortal: boolean;
  stripeConfigured: boolean;
  subscriptionError: string | null;
  refreshSubscriptionStatus: (options?: {
    sessionId?: string;
    paymentIntentId?: string;
    reconcile?: boolean;
  }) => Promise<SubscriptionStatusResponse | null>;
}

const SubscriptionContext = createContext<SubscriptionContextType | undefined>(undefined);

const EMPTY_STATE: SubscriptionStatusResponse = {
  active: false,
  status: "none",
  paidUntil: null,
  cancelAtPeriodEnd: false,
  hasBillingPortal: false,
  stripeConfigured: false,
};

export const SubscriptionProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { firebaseUser, authReady } = useAuth();
  const [state, setState] = useState<SubscriptionStatusResponse>(EMPTY_STATE);
  const [subscriptionLoading, setSubscriptionLoading] = useState<boolean>(false);
  const [subscriptionError, setSubscriptionError] = useState<string | null>(null);
  const activeUidRef = useRef<string | null>(null);

  const refreshSubscriptionStatus = useCallback(
    async (options?: {
      sessionId?: string;
      paymentIntentId?: string;
      reconcile?: boolean;
    }): Promise<SubscriptionStatusResponse | null> => {
      const uid = firebaseUser?.uid || null;
      if (!uid) {
        setState(EMPTY_STATE);
        setSubscriptionLoading(false);
        setSubscriptionError(null);
        return null;
      }

      try {
        setSubscriptionError(null);
        const result = await fetchSubscriptionStatus(options);
        if (activeUidRef.current === uid) {
          setState(result);
        }
        return result;
      } catch (err: any) {
        if (activeUidRef.current === uid) {
          setSubscriptionError(err?.message || "Failed to check subscription status.");
          setState((prev) => ({ ...prev, active: false }));
        }
        return null;
      }
    },
    [firebaseUser?.uid]
  );

  // Strictly reset and re-fetch subscription state whenever Firebase UID changes
  useEffect(() => {
    const uid = firebaseUser?.uid || null;
    activeUidRef.current = uid;

    if (!authReady) return;

    if (!uid) {
      setState(EMPTY_STATE);
      setSubscriptionLoading(false);
      setSubscriptionError(null);
      return;
    }

    let cancelled = false;
    setState(EMPTY_STATE);
    setSubscriptionLoading(true);
    setSubscriptionError(null);

    const searchParams =
      typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
    const sessionId = searchParams?.get("session_id") || undefined;
    const paymentIntentId = searchParams?.get("payment_intent") || undefined;
    const isPaymentReturn = searchParams?.get("platnosc") === "ok" || Boolean(paymentIntentId);

    fetchSubscriptionStatus({
      sessionId,
      paymentIntentId,
      reconcile: isPaymentReturn,
    })
      .then((result) => {
        if (!cancelled && activeUidRef.current === uid) {
          setState(result);
        }
      })
      .catch((err: any) => {
        if (!cancelled && activeUidRef.current === uid) {
          setSubscriptionError(err?.message || "Failed to check subscription status.");
          setState(EMPTY_STATE);
        }
      })
      .finally(() => {
        if (!cancelled && activeUidRef.current === uid) {
          setSubscriptionLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [firebaseUser?.uid, authReady]);

  // Periodic background polling when subscription is not yet active (every 8s) to reconcile webhooks and auto-unlock
  useEffect(() => {
    const uid = firebaseUser?.uid || null;
    if (!uid || state.active || !authReady) return;

    let active = true;
    const interval = setInterval(async () => {
      if (!active || activeUidRef.current !== uid || state.active) return;
      try {
        const res = await fetchSubscriptionStatus({ reconcile: true });
        if (active && activeUidRef.current === uid && res?.active) {
          setState(res);
        }
      } catch {
        // Ignore transient poll network errors
      }
    }, 8000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [firebaseUser?.uid, state.active, authReady, refreshSubscriptionStatus]);

  // If any server API responds with HTTP 402 Payment Required, immediately lock UI and re-verify
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handlePaymentRequired = () => {
      setState((prev) => ({ ...prev, active: false }));
      if (activeUidRef.current) {
        void refreshSubscriptionStatus({ reconcile: true });
      }
    };
    window.addEventListener(PAYMENT_REQUIRED_EVENT, handlePaymentRequired);
    return () => {
      window.removeEventListener(PAYMENT_REQUIRED_EVENT, handlePaymentRequired);
    };
  }, [refreshSubscriptionStatus]);

  return (
    <SubscriptionContext.Provider
      value={{
        subscriptionLoading,
        subscriptionActive: state.active,
        subscriptionStatus: state.status,
        paidUntil: state.paidUntil,
        cancelAtPeriodEnd: state.cancelAtPeriodEnd,
        hasBillingPortal: state.hasBillingPortal,
        stripeConfigured: state.stripeConfigured,
        subscriptionError,
        refreshSubscriptionStatus,
      }}
    >
      {children}
    </SubscriptionContext.Provider>
  );
};

export function useSubscription(): SubscriptionContextType {
  const ctx = useContext(SubscriptionContext);
  if (!ctx) {
    throw new Error("useSubscription must be used within SubscriptionProvider");
  }
  return ctx;
}
