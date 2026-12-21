"use client"

import { useEffect, useState } from "react"

import { consentWording, myConsent, saveMyConsent, type ConsentChoice, type ConsentWording } from "../../consent-actions"

/**
 * Optional marketing permission for CrossFriend (owner rules, 22 Dec 2026). Same behaviour as the
 * PranaJiva storefront's MarketingConsent: never pre-ticked, one tick per channel, the sister brand as
 * a separate tick, and nothing shown until the owner approves the words in OPS.
 */

type Channel = ConsentChoice["channel"]
const BRAND = "crossfriend"
const CHANNELS: { id: Channel; en: string; hi: string }[] = [
  { id: "whatsapp", en: "WhatsApp", hi: "व्हाट्सऐप" },
  { id: "sms", en: "SMS", hi: "एसएमएस" },
  { id: "email", en: "Email", hi: "ईमेल" },
  { id: "push", en: "Notifications", hi: "नोटिफ़िकेशन" },
]

const choicesFrom = (ticked: Set<Channel>, cross: boolean): ConsentChoice[] =>
  CHANNELS.flatMap((c) => [
    { brand: BRAND, scope: "brand" as const, channel: c.id, allowed: ticked.has(c.id) },
    { brand: BRAND, scope: "cross_brand" as const, channel: c.id, allowed: cross && ticked.has(c.id) },
  ])

export default function MarketingConsent({
  mode = "form",
  onChange,
}: {
  mode?: "form" | "account"
  onChange?: (choices: ConsentChoice[]) => void
}) {
  const [wording, setWording] = useState<ConsentWording[]>([])
  const [ticked, setTicked] = useState<Set<Channel>>(new Set())
  const [cross, setCross] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const hi = typeof document !== "undefined" && document.documentElement.lang.startsWith("hi")

  useEffect(() => {
    let live = true
    consentWording().then((w) => live && setWording(w))
    if (mode === "account") {
      myConsent().then((mine) => {
        if (!live) return
        const yes = mine.filter((c) => c.brand === BRAND && c.allowed)
        setTicked(new Set(yes.filter((c) => c.scope === "brand").map((c) => c.channel)))
        setCross(yes.some((c) => c.scope === "cross_brand"))
      })
    }
    return () => {
      live = false
    }
  }, [mode])

  const own = wording.find((w) => w.scope === "brand")
  const other = wording.find((w) => w.scope === "cross_brand")
  if (!own) return null

  const update = (next: Set<Channel>, nextCross: boolean) => {
    setTicked(next)
    setCross(nextCross)
    setStatus(null)
    if (mode === "form") onChange?.(choicesFrom(next, nextCross).filter((c) => c.allowed))
  }
  const toggle = (c: Channel) => {
    const next = new Set(ticked)
    if (next.has(c)) next.delete(c)
    else next.add(c)
    update(next, cross && next.size > 0)
  }
  const save = async () => {
    setBusy(true)
    const r = await saveMyConsent(choicesFrom(ticked, cross))
    setStatus(r.ok ? (hi ? "सहेज लिया गया।" : "Saved.") : r.error ?? "Not saved.")
    setBusy(false)
  }

  return (
    <fieldset className="rounded-xl border border-ui-border-base bg-white px-4 py-3 text-small-regular">
      <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-ui-fg-subtle">{hi ? "वैकल्पिक" : "Optional"}</legend>
      <p className="leading-relaxed text-ui-fg-base">{hi ? own.hi : own.en}</p>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
        {CHANNELS.map((c) => (
          <label key={c.id} className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" checked={ticked.has(c.id)} onChange={() => toggle(c.id)} className="h-4 w-4" />
            <span>{hi ? c.hi : c.en}</span>
          </label>
        ))}
      </div>
      {other && (
        <label className={`mt-3 flex gap-2 ${ticked.size ? "cursor-pointer" : "opacity-50"}`}>
          <input type="checkbox" disabled={!ticked.size} checked={cross} onChange={() => update(ticked, !cross)} className="mt-0.5 h-4 w-4" />
          <span className="leading-relaxed text-ui-fg-subtle">{hi ? other.hi : other.en}</span>
        </label>
      )}
      {mode === "account" && (
        <div className="mt-3 flex items-center gap-3">
          <button type="button" onClick={save} disabled={busy} className="rounded-full bg-ui-fg-base px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-60">
            {busy ? (hi ? "सहेजा जा रहा है…" : "Saving…") : hi ? "पसंद सहेजें" : "Save preferences"}
          </button>
          {status && <span className="text-xs text-ui-fg-subtle" role="status">{status}</span>}
        </div>
      )}
    </fieldset>
  )
}
