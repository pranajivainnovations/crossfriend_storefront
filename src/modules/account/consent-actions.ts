"use server"

import { cookies } from "next/headers"

/**
 * Marketing permission for CrossFriend, through the server (the backend is not addressable from the
 * browser here). Only async functions are exported: this is a "use server" file.
 */

const BACKEND = process.env.MEDUSA_BACKEND_URL || process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9001"

const headers = () => {
  const token = cookies().get("_medusa_jwt")?.value
  return { "Content-Type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }
}

export interface ConsentWording {
  version: string
  scope: "brand" | "cross_brand"
  en: string
  hi: string
}
export interface ConsentChoice {
  brand: string
  scope: "brand" | "cross_brand"
  channel: "whatsapp" | "sms" | "email" | "push"
  allowed: boolean
}

/** The approved words; empty (and no box shown) until the owner approves them in OPS. */
export async function consentWording(): Promise<ConsentWording[]> {
  try {
    const res = await fetch(`${BACKEND}/store/consent?brand=crossfriend`, { cache: "no-store" })
    const data = await res.json()
    return Array.isArray(data.wording) ? data.wording : []
  } catch {
    return []
  }
}

export async function myConsent(): Promise<ConsentChoice[]> {
  try {
    const res = await fetch(`${BACKEND}/store/consent/me`, { headers: headers(), cache: "no-store" })
    if (!res.ok) return []
    return (await res.json()).choices ?? []
  } catch {
    return []
  }
}

export async function saveMyConsent(choices: ConsentChoice[]): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`${BACKEND}/store/consent/me`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ source: "account", choices }),
      cache: "no-store",
    })
    const data = await res.json().catch(() => ({}))
    return res.ok ? { ok: true } : { ok: false, error: data.error ?? "Not saved. Please try again." }
  } catch {
    return { ok: false, error: "Not saved. Please check your connection and try again." }
  }
}
