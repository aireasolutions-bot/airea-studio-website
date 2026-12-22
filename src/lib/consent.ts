/* Cookie consent: what the visitor allowed, and what applies until they answer.
 *
 * The default depends on where they are. The edge middleware works that out and
 * hands it over in a cookie, so nothing here waits on a lookup:
 *   opt-out — tracking runs until the visitor turns it off (United States)
 *   opt-in  — nothing loads until the visitor says yes (everywhere else, and
 *             whenever the country is unknown)
 *
 * src/lib/tracking.ts acts on this; src/components/CookieConsent.tsx asks.
 */

export type Consent = { analytics: boolean; marketing: boolean };

/** Countries where tracking may start before the visitor answers. */
export const OPT_OUT_COUNTRIES = ["US"];

export const REGION_COOKIE = "airea_region";
const CONSENT_COOKIE = "airea_consent";
/** Raise this to ask everyone again, e.g. when a new kind of tracking is added. */
const VERSION = 1;
const SIX_MONTHS = 60 * 60 * 24 * 182;

const CHANGED = "airea-consent-changed";

/** Both cookies cover every aireastudio.ai address, so the app at
 * app.aireastudio.ai can follow the same choice. */
export const sharedDomain = (host: string) => (host.endsWith("aireastudio.ai") ? "; Domain=.aireastudio.ai" : "");

function readCookie(name: string): string | null {
  const hit = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
}

/** What the visitor chose, or null if they haven't answered yet. */
export function savedConsent(): Consent | null {
  try {
    const v = JSON.parse(readCookie(CONSENT_COOKIE) ?? "null");
    return v?.v === VERSION ? { analytics: v.analytics === true, marketing: v.marketing === true } : null;
  } catch {
    return null;
  }
}

/** Global Privacy Control: a browser setting that says "don't share my data for
 * ads". California and other US states require sites to honour it. */
export function hasPrivacySignal(): boolean {
  return (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
}

/** What applies until the visitor answers. */
export function defaultConsent(): Consent {
  const allowed = readCookie(REGION_COOKIE) === "opt-out";
  return { analytics: allowed, marketing: allowed && !hasPrivacySignal() };
}

/** What tracking may do right now. */
export const currentConsent = (): Consent => savedConsent() ?? defaultConsent();

export function saveConsent(choice: Consent): void {
  const value = encodeURIComponent(JSON.stringify({ v: VERSION, ...choice, at: Math.floor(Date.now() / 1000) }));
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${CONSENT_COOKIE}=${value}; Path=/; Max-Age=${SIX_MONTHS}; SameSite=Lax${secure}${sharedDomain(window.location.hostname)}`;
  // Any request to the site makes the middleware renew the cookie (see below).
  fetch("/", { method: "HEAD", keepalive: true }).catch(() => {});
  window.dispatchEvent(new Event(CHANGED));
}

/** For the server: the visitor's saved answer as a new cookie, with the time it
 * has left. Safari deletes cookies set by page scripts after 7 days (1 day for
 * people who came from an ad), which would forget a "no". Ones the server sets
 * are kept. */
export function renewedConsent(cookieHeader: string): string | null {
  const value = cookieHeader.match(new RegExp(`(?:^|; )${CONSENT_COOKIE}=([^;]+)`))?.[1];
  if (!value) return null;
  try {
    const left = JSON.parse(decodeURIComponent(value)).at + SIX_MONTHS - Math.floor(Date.now() / 1000);
    return left > 0 ? `${CONSENT_COOKIE}=${value}; Max-Age=${left}` : null;
  } catch {
    return null;
  }
}

export function onConsentChange(fn: () => void): void {
  window.addEventListener(CHANGED, fn);
}
