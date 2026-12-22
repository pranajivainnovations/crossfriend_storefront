"use client"

import { useState } from "react"

/**
 * Opt-in publishing for a generated design.
 *
 * Designs are private now (see migration 1723200000000) because their prompts routinely name the
 * recipient and the occasion — "Happy birthday Priya" was going into a public gallery the moment it
 * was generated, which is a poor showing for a surprise cake. This is how a customer chooses to share
 * one anyway.
 *
 * Deliberately states what sharing exposes. "Share" alone doesn't tell anyone that the prompt travels
 * with the image, and the prompt is the part carrying the personal detail.
 */
/**
 * What sharing means, said the same way before generating (the Studio's tickbox) and after (this
 * toggle). The picture itself is public, so any name or message written on the cake is too. The
 * customer's typed prompt is NOT published: the gallery describes a design from its attributes.
 */
export const GALLERY_DISCLOSURE =
  "Shared designs are public and may appear in Google and other search engines, including any name or message written on the cake in the picture. Your typed description stays private."

export default function ShareToCommunityToggle({
  designId,
  // What the design was saved as: public only if the customer ticked "share" before generating
  // (22 Dec 2026). Callers pass the real value; false is the safe default.
  initialIsPublic = false,
  onVisibilityChange,
}: {
  /** Server-side design id. Locally-generated designs that haven't been persisted have none. */
  designId?: string
  initialIsPublic?: boolean
  /**
   * Reports the confirmed state upward, so the share sheet knows where it may point.
   *
   * A private design's gallery page stops resolving, so sharing a link to it would send a friend to
   * a 404. Only the parent can make that call, and it cannot without knowing this state — hence a
   * callback rather than leaving the answer inside this component.
   *
   * Called on the optimistic change and again on a revert, so the parent tracks whatever this button
   * is currently showing rather than briefly disagreeing with it.
   */
  onVisibilityChange?: (designId: string, isPublic: boolean) => void
}) {
  const [isPublic, setIsPublic] = useState(initialIsPublic)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!designId) return null

  const toggle = async () => {
    if (saving) return
    const next = !isPublic
    setSaving(true)
    setError(null)
    // Optimistic — this is a low-stakes preference and the round trip is slow enough to feel broken
    // otherwise. Reverted below if the server disagrees.
    setIsPublic(next)
    onVisibilityChange?.(designId, next)

    try {
      const res = await fetch(`/api/ai-studio/designs/${designId}/visibility`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPublic: next }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || "Could not update this design.")
      }
    } catch (e) {
      setIsPublic(!next)
      onVisibilityChange?.(designId, !next)
      setError(e instanceof Error ? e.message : "Could not update this design.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={toggle}
        disabled={saving}
        aria-pressed={isPublic}
        className={`flex w-full items-start gap-2 rounded-xl border px-3 py-2 text-left transition disabled:opacity-60 ${
          isPublic
            ? "border-emerald-200 bg-emerald-50"
            : "border-slate-200 bg-white hover:border-cf-purple-300"
        }`}
      >
        <span
          className={`mt-0.5 flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition ${
            isPublic ? "bg-emerald-500" : "bg-slate-300"
          }`}
        >
          <span
            className={`h-3 w-3 rounded-full bg-white transition-transform ${
              isPublic ? "translate-x-3" : "translate-x-0"
            }`}
          />
        </span>
        <span className="min-w-0">
          <span className="block text-[11px] font-bold text-slate-800">
            {isPublic ? "Shared with the community" : "Kept private"}
          </span>
          <span className="block text-[10px] leading-snug text-slate-500">
            {isPublic
              ? `${GALLERY_DISCLOSURE} Turn off to keep it private.`
              : "Hidden from the gallery. Only you can see it."}
          </span>
        </span>
      </button>
      {error && <p className="mt-1 text-[10px] font-medium text-red-500">{error}</p>}
    </div>
  )
}
