/**
 * CrossFriend copy of the PranaJiva storefront's src/lib/attribution.ts (a separate app, so the lines
 * are repeated rather than shared; keep the two in step). Same rules; consent is CrossFriend's own
 * analytics choice (cf_consent_v1 = "granted"). Owner approval for both brands: 22 Dec 2026.
 *
 * Where an order's visit came from — Sprint 8 Phase E (owner rules, 12 Dec 2026).
 *
 *   Consent first  Nothing is noted until the visitor has chosen "Accept All" (owner rule, 12 Dec 2026).
 *                  A visit before that leaves no attribution data at all. If they accept part-way through
 *                  a visit, that visit's source is recorded as not known (never guessed as Direct); noting
 *                  starts with their next visit. Some landing sources are lost, by design.
 *   This visit     With consent, the first noted page of a visit keeps the referrer's HOST (never the full
 *                  URL), any utm_* values and the path in sessionStorage: this tab only, gone when it
 *                  closes, never sent anywhere on its own.
 *   Earlier visits With consent, qualifying (non-direct) visits are kept in localStorage for up to 30
 *                  days, at most five, so a later order can show an assist.
 *   First visit    With consent, the first noted visit is also kept in localStorage for up to 90 days
 *                  (first-touch), so a later sign-up, sample request or order can show what first
 *                  brought the visitor, beside the visit that did it (Dec 2026).
 *   Checkout       Sends the source with the order ONLY when consent is "accepted" at that moment.
 *                  The same payload goes with a sign-up and a sample request.
 *                  Otherwise it sends the consent state alone and the order is stored "Not captured".
 *                  Attribution is optional: the order never depends on it.
 *   Withdrawal     Declining analytics deletes the stores at once (cookie-banner → clearAttribution).
 *
 * Never: IP, user agent, device or visitor ids, fingerprinting, or anything about the referring page.
 */

export const VISIT_KEY = 'cf-attr-visit';
export const EARLIER_KEY = 'cf-attr-earlier';
export const FIRST_KEY = 'cf-attr-first';
export const WINDOW_DAYS = 30;
export const FIRST_DAYS = 90;
const MAX_EARLIER = 5;
const OWN = ['crossfriend.in', 'www.crossfriend.in', 'localhost'];
const UTM = /^[a-z0-9._-]{1,100}$/;

export interface Touch {
  host: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  /** On printed QR codes: the parcel's random token. Nothing about the person. */
  utmContent?: string | null;
  landingPath: string | null;
  landedAt: string;
  /** Consent came part-way through this visit: its source is not known and is never sent. */
  unknown?: boolean;
}

export type ConsentState = 'granted' | 'declined' | 'unset';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const utm = (v: string | null) => {
  const s = (v ?? '').trim().toLowerCase();
  return UTM.test(s) ? s : null;
};

function hostOf(referrer: string): string | null {
  try {
    const h = new URL(referrer).hostname.toLowerCase();
    return h && !OWN.includes(h) ? h : null;
  } catch {
    return null;
  }
}

/** A touch from what the page itself knows: document.referrer and its own URL. */
export function touchFrom(href: string, referrer: string, now = new Date()): Touch {
  const u = new URL(href);
  return {
    host: hostOf(referrer),
    utmSource: utm(u.searchParams.get('utm_source')),
    utmMedium: utm(u.searchParams.get('utm_medium')),
    utmCampaign: utm(u.searchParams.get('utm_campaign')),
    utmContent: utm(u.searchParams.get('utm_content')),
    landingPath: u.pathname.slice(0, 300) || '/',
    landedAt: now.toISOString(),
  };
}

const qualifies = (t: Touch) => !t.unknown && Boolean(t.host || t.utmSource);

function read<T>(store: Store, key: string): T | null {
  try {
    const v = store.getItem(key);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}

function write(store: Store, key: string, value: unknown) {
  try {
    store.setItem(key, JSON.stringify(value));
  } catch {
    /* Blocked storage: nothing is kept, the order still goes through. */
  }
}

function keepEarlier(local: Store, t: Touch, now: Date) {
  if (!qualifies(t)) return;
  const from = now.getTime() - WINDOW_DAYS * 864e5;
  const list = (read<Touch[]>(local, EARLIER_KEY) ?? []).filter((x) => new Date(x.landedAt).getTime() >= from && x.landedAt !== t.landedAt);
  write(local, EARLIER_KEY, [t, ...list].slice(0, MAX_EARLIER));
}

/**
 * Each page load with consent. Without consent nothing is read or written (and anything left from an
 * earlier choice is removed). With consent, only the first noted page of a visit counts.
 */
export function noteVisit(session: Store, local: Store, consent: ConsentState, href: string, referrer: string, now = new Date()) {
  if (consent !== 'granted') {
    clearAttribution(session, local);
    return;
  }
  const existing = read<Touch>(session, VISIT_KEY);
  const visit = existing ?? touchFrom(href, referrer, now);
  if (!existing) write(session, VISIT_KEY, visit);
  keepEarlier(local, visit, now);
  keepFirst(local, visit, now);
}

/** The first noted visit with consent, kept for 90 days; a known visit only (never "source not known"). */
function keepFirst(local: Store, t: Touch, now: Date) {
  if (t.unknown) return;
  const first = read<Touch>(local, FIRST_KEY);
  const stale = !first || new Date(first.landedAt).getTime() < now.getTime() - FIRST_DAYS * 864e5;
  if (stale) write(local, FIRST_KEY, t);
}

/**
 * "Accept All" part-way through a visit: the visit is marked "source not known" (nothing about how it
 * arrived is read), so a later page of the same visit cannot record it as Direct. "Essential Only"
 * clears everything.
 */
export function onConsentChanged(session: Store, local: Store, consent: ConsentState, now = new Date()) {
  if (consent !== 'granted') {
    clearAttribution(session, local);
    return;
  }
  if (!read<Touch>(session, VISIT_KEY)) {
    write(session, VISIT_KEY, { host: null, utmSource: null, utmMedium: null, utmCampaign: null, landingPath: null, landedAt: now.toISOString(), unknown: true });
  }
}

export function clearAttribution(session: Store, local: Store) {
  try {
    session.removeItem(VISIT_KEY);
  } catch {}
  try {
    local.removeItem(EARLIER_KEY);
  } catch {}
  try {
    local.removeItem(FIRST_KEY);
  } catch {}
}

/** What checkout sends. Without consent: the consent state only. */
export function attributionForCheckout(session: Store, local: Store, consent: ConsentState, now = new Date()) {
  if (consent !== 'granted') return { consent };
  const visit = read<Touch>(session, VISIT_KEY);
  const primary = visit && !visit.unknown ? visit : null;
  const from = now.getTime() - WINDOW_DAYS * 864e5;
  const earlier = (read<Touch[]>(local, EARLIER_KEY) ?? []).filter(
    (x) => x.landedAt !== visit?.landedAt && new Date(x.landedAt).getTime() >= from && new Date(x.landedAt).getTime() < now.getTime()
  );
  const kept = read<Touch>(local, FIRST_KEY);
  const first = kept && new Date(kept.landedAt).getTime() >= now.getTime() - FIRST_DAYS * 864e5 ? kept : undefined;
  return { consent, primary: primary ?? undefined, earlier, first };
}

/** The same payload for a sign-up or a sample request, read from this browser's own stores. */
export function attributionNow(): ReturnType<typeof attributionForCheckout> | undefined {
  try {
    return attributionForCheckout(sessionStorage, localStorage, consentFrom(localStorage.getItem('cf_consent_v1')));
  } catch {
    return undefined;
  }
}

/** The stored cookie choice (cf_consent_v1), as the order records it. */
export function consentFrom(stored: string | null): ConsentState {
  return stored === 'granted' ? 'granted' : stored === 'denied' ? 'declined' : 'unset';
}
