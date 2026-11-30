import { createContext, useContext, useState, useEffect, type ReactNode } from "react";
import {
  type GuestInvoiceDraft,
  type GuestInvoiceLine,
  LOCAL_STORAGE_KEY,
  defaultGuestDraft,
  hydrateGuestDraft,
  DEMO_PRELOADED_CLIENT,
  DEMO_PRELOADED_LINES,
} from "../lib/guestDraft";

export type { GuestInvoiceDraft, GuestInvoiceLine };
export { DEMO_PRELOADED_CLIENT, DEMO_PRELOADED_LINES };

interface GuestDraftContextValue {
  draft: GuestInvoiceDraft;
  updateDraft: (patch: Partial<GuestInvoiceDraft>) => void;
  clearDraft: () => void;
}

const GuestDraftContext = createContext<GuestDraftContextValue | null>(null);

export function GuestDraftProvider({ children }: { children: ReactNode }) {
  const [draft, setDraft] = useState<GuestInvoiceDraft>(() => {
    try {
      const stored = localStorage.getItem(LOCAL_STORAGE_KEY);
      return hydrateGuestDraft(stored);
    } catch (e) {
      console.error("Error reading guest draft from localStorage", e);
      return defaultGuestDraft();
    }
  });

  useEffect(() => {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(draft));
  }, [draft]);

  const updateDraft = (patch: Partial<GuestInvoiceDraft>) => {
    setDraft((prev) => ({
      ...prev,
      ...patch,
      updated_at: Date.now(),
    }));
  };

  const clearDraft = () => {
    const reset = defaultGuestDraft();
    setDraft(reset);
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(reset));
  };

  return (
    <GuestDraftContext.Provider value={{ draft, updateDraft, clearDraft }}>
      {children}
    </GuestDraftContext.Provider>
  );
}

export function useGuestDraft() {
  const context = useContext(GuestDraftContext);
  if (!context) {
    throw new Error("useGuestDraft must be used within a GuestDraftProvider");
  }
  return context;
}
