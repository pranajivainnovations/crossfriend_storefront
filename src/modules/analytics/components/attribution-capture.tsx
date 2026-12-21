"use client"

import { useEffect } from "react"

import { consentFrom, noteVisit, onConsentChanged } from "@lib/analytics/attribution"
import { CONSENT_CHANGE_EVENT, CONSENT_STORAGE_KEY } from "@lib/analytics/consent"

/** Notes where a visit came from, only after "Accept" (lib/analytics/attribution.ts). Renders nothing. */
export default function AttributionCapture() {
  useEffect(() => {
    const consent = () => {
      try {
        return consentFrom(localStorage.getItem(CONSENT_STORAGE_KEY))
      } catch {
        return "unset" as const
      }
    }
    try {
      noteVisit(sessionStorage, localStorage, consent(), window.location.href, document.referrer)
    } catch {
      /* Storage blocked: nothing is noted, and nothing depends on it. */
    }
    const changed = () => {
      try {
        onConsentChanged(sessionStorage, localStorage, consent())
      } catch {}
    }
    window.addEventListener(CONSENT_CHANGE_EVENT, changed)
    return () => window.removeEventListener(CONSENT_CHANGE_EVENT, changed)
  }, [])
  return null
}
