// Where a new account came from. First touch wins, except that a tagged link (?src=) replaces an untagged visit,
// so a flyer QR scanned after an earlier plain visit still gets the credit.

const SOCIAL = /(^|\.)(instagram|facebook|fb|tiktok|twitter|x|t|snapchat|youtube|youtu|linkedin|threads|pinterest|reddit)\.(com|co|be|net|me)$/;
const SEARCH = /(^|\.)(google|bing|duckduckgo|yahoo|ecosia|brave)\.[a-z.]+$/;

/** A source tag from ?src=, or ?utm_source (+ utm_campaign). Lowercase letters, digits and dashes only. */
export function sourceTag(params: URLSearchParams): string | null {
  const clean = (s: string | null) => (s ?? "").toLowerCase().trim().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  const src = clean(params.get("src"));
  if (src) return src;
  const utm = clean(params.get("utm_source"));
  if (!utm) return null;
  const campaign = clean(params.get("utm_campaign"));
  return (campaign ? `${utm}-${campaign}` : utm).slice(0, 40);
}

/** The other site's host name, or null when the visit came from ProLyt itself or the host looks wrong. */
export function referrerHost(referrer: string, ownHost: string): string | null {
  try {
    const h = new URL(referrer).hostname.toLowerCase().replace(/^www\./, "");
    const own = ownHost.toLowerCase().replace(/^www\./, "");
    if (!/^[a-z0-9.-]{3,100}$/.test(h) || h === own || h.endsWith(".prolyt.app") || h === "prolyt.app") return null;
    return h;
  } catch {
    return null;
  }
}

/** Which kind of link brought them in. */
export function channelFor(landing: string | null, hasRef: boolean, source: string | null = null, refHost: string | null = null) {
  if (landing?.startsWith("/join-team/")) return "team_link";
  if (landing?.startsWith("/e/") || landing?.startsWith("/register-team/")) return "event_link";
  if (landing?.startsWith("/p/")) return "recruiting_link";
  if (landing?.startsWith("/join/") || landing?.startsWith("/link/")) return "invite";
  if (source) return "tagged_link";
  if (hasRef) return "share";
  if (refHost && SOCIAL.test(refHost)) return "social";
  if (refHost && SEARCH.test(refHost)) return "search";
  if (refHost) return "website";
  return "direct";
}
