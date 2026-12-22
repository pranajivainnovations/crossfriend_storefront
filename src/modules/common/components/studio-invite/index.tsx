import { hasProducts, type Listing } from "@lib/data/catalogue-state"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

/** Occasions the Studio can preselect (its own selector values, lower-cased). */
const STUDIO_OCCASIONS = new Set(["birthday", "anniversary", "wedding", "festival", "kids", "special"])

/**
 * Shown on a shop or occasion page while that page has no live products: instead of an empty grid
 * being the first thing a visitor meets, the AI Cake Studio is — opened with this page's occasion
 * already chosen where the Studio offers it. Renders nothing once products exist.
 */
export default async function StudioInvite({ listing, occasion, label }: { listing: Listing; occasion?: string; label?: string }) {
  // Only on a page that is itself empty (an unknown answer shows nothing).
  if ((await hasProducts(listing)) !== false) return null

  const key = occasion?.trim().toLowerCase()
  const href = key && STUDIO_OCCASIONS.has(key) ? `/ai-cake-studio?occasion=${encodeURIComponent(key)}#ai-studio` : "/ai-cake-studio#ai-studio"
  const named = label ?? (key && STUDIO_OCCASIONS.has(key) ? key : undefined)
  const what = named ? `${named.toLowerCase()} cake` : "cake"

  return (
    <aside className="content-container pt-6">
      <div className="flex flex-col gap-4 rounded-2xl bg-gradient-to-r from-cf-purple-600 to-fuchsia-600 p-5 text-white shadow-md small:flex-row small:items-center small:justify-between small:p-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-white/80">Ready-made items are coming soon</p>
          <p className="mt-1 text-lg font-bold">Design your {what} with AI — free</p>
          <p className="mt-1 text-sm text-white/85">
            Describe it in your own words and see it designed in seconds in the AI Cake Studio.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <LocalizedClientLink
            href={href}
            className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-bold text-cf-purple-700 transition hover:bg-cf-purple-50"
          >
            <span aria-hidden="true">✨</span> Open AI Cake Studio
          </LocalizedClientLink>
          <LocalizedClientLink
            href="/ai-cake-studio/gallery"
            className="inline-flex items-center rounded-xl border border-white/40 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/10"
          >
            See designs
          </LocalizedClientLink>
        </div>
      </div>
    </aside>
  )
}
