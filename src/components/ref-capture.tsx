"use client";
import { useEffect } from "react";
import { referrerHost, sourceTag } from "@/lib/domain/attribution";

// First-touch attribution, kept 30 days so a signup can be credited:
// - prolyt_ref: a personal referral code (?r=CODE) and the page it landed on, plus a counted link open.
// - prolyt_src: every first visit's source tag (?src= or utm_source), the other site that sent them, and the landing page.
//   A tagged visit replaces an untagged one, so a flyer QR still gets credit after an earlier plain visit.
// Nothing personal is stored: just tags, a site's host name and a random visitor id.
export function RefCapture() {
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      const cookie = (n: string) => document.cookie.split("; ").find((c) => c.startsWith(`${n}=`))?.slice(n.length + 1);
      const secure = location.protocol === "https:" ? "; Secure" : "";
      const set = (n: string, v: string, days: number) => { document.cookie = `${n}=${encodeURIComponent(v)}; Max-Age=${60 * 60 * 24 * days}; Path=/; SameSite=Lax${secure}`; };
      if (!cookie("prolyt_anon")) set("prolyt_anon", Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join(""), 365);
      // Sent to sign-in first? The page they were headed to is the real landing page.
      const next = url.pathname === "/login" ? url.searchParams.get("next") : null;
      const landing = next && next.startsWith("/") && !next.startsWith("//") ? next : url.pathname;

      const src = sourceTag(url.searchParams);
      const from = referrerHost(document.referrer, location.hostname);
      const had = decodeURIComponent(cookie("prolyt_src") ?? "");
      const hadTag = had !== "" && had.split("|")[0] !== "";
      if (!url.pathname.startsWith("/auth/") && (!had || (src && !hadTag))) set("prolyt_src", `${src ?? ""}|${from ?? ""}|${landing.slice(0, 200)}`, 30);

      const code = url.searchParams.get("r");
      if (!code || !/^[a-z0-9]{8}$/.test(code)) return;
      if (!cookie("prolyt_ref")) set("prolyt_ref", `${code}|${landing}`, 30);
      const key = `prolyt_opened_${code}_${landing}`;
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
      navigator.sendBeacon?.("/api/track", JSON.stringify({ event: "link_opened", path: landing, ref: code }));
    } catch {
      // Storage blocked (private mode): attribution is best-effort.
    }
  }, []);
  return null;
}
