import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";

function getHeaderOffset(): number {
  const header = document.querySelector("header");
  if (header) {
    const rect = header.getBoundingClientRect();
    if (rect.height > 0) {
      return Math.ceil(rect.height) + 16;
    }
  }
  return 96;
}

function scrollToTargetElement(targetId: string): boolean {
  const target = document.getElementById(targetId);
  if (!target) return false;
  const top = Math.max(0, target.getBoundingClientRect().top + window.scrollY - getHeaderOffset());
  window.scrollTo({ top, behavior: "auto" });
  return true;
}

export function ScrollManager() {
  const { pathname, hash } = useLocation();
  const prevPathnameRef = useRef<string>(pathname);

  useEffect(() => {
    const cleanHash = hash ? decodeURIComponent(hash.replace(/^#/, "")) : "";
    const pathnameChanged = prevPathnameRef.current !== pathname;
    prevPathnameRef.current = pathname;

    if (!cleanHash) {
      if (pathnameChanged) {
        window.scrollTo({ top: 0, behavior: "auto" });
      }
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let observer: MutationObserver | null = null;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const tryScroll = (): boolean => {
      if (cancelled) return true;
      if (scrollToTargetElement(cleanHash)) {
        // Re-align once on the next frame in case fonts or layout settle right after lazy mount
        rafId = window.requestAnimationFrame(() => {
          if (!cancelled) scrollToTargetElement(cleanHash);
        });
        return true;
      }
      return false;
    };

    if (!tryScroll()) {
      observer = new MutationObserver(() => {
        if (tryScroll() && observer) {
          observer.disconnect();
          observer = null;
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });

      timeoutId = setTimeout(() => {
        if (observer) {
          observer.disconnect();
          observer = null;
        }
      }, 4000);
    }

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (observer) observer.disconnect();
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [pathname, hash]);

  useEffect(() => {
    const handleHashChange = () => {
      const id = decodeURIComponent(window.location.hash.replace(/^#/, ""));
      if (id) {
        window.requestAnimationFrame(() => {
          scrollToTargetElement(id);
        });
      }
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  return null;
}
