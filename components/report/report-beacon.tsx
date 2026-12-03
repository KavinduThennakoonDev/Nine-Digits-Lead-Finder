"use client";

import { useEffect } from "react";

/**
 * Tells the server the report was opened. Runs in the browser only, so chat
 * apps that fetch the link for a preview don't count as the prospect reading it.
 */
export function ReportBeacon({ slug }: { slug: string }) {
  useEffect(() => {
    const key = `nd-report-viewed:${slug}`;
    try {
      if (sessionStorage.getItem(key)) return; // one view per tab session
    } catch {
      // storage blocked: still count it
    }
    const t = setTimeout(() => {
      try {
        sessionStorage.setItem(key, "1");
      } catch {}
      fetch(`/api/r/${slug}/view`, { method: "POST", keepalive: true }).catch(() => {});
    }, 1500);
    return () => clearTimeout(t);
  }, [slug]);
  return null;
}
