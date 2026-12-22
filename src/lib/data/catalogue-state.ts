import type { Metadata } from "next"
import { cache } from "react"

import { getProductsList } from "@lib/data"

/**
 * How many CrossFriend products are live, or null when the backend could not say.
 *
 * Routed through getProductsList so it inherits the CrossFriend sales-channel filter (the same
 * reason the sitemap counts this way): PranaJiva's stock must never make a CrossFriend page look
 * populated. One row is fetched; Medusa computes the count. Cached per request.
 */
export const liveProductCount = cache(async (): Promise<number | null> => {
  try {
    const { response } = await getProductsList({ queryParams: { limit: 1 } })
    return typeof response?.count === "number" ? response.count : null
  } catch {
    return null
  }
})

/**
 * Commercial listing pages stay reachable while the catalogue is empty, but are kept out of the
 * index: an empty grid is what Google calls thin, and that judgement is sticky. `follow` stays on
 * so links through them still count. An unknown count changes nothing — a backend hiccup must
 * never de-index the site. Lifts itself the moment one product is published.
 */
export async function emptyListingRobots(): Promise<Metadata["robots"] | undefined> {
  return (await liveProductCount()) === 0 ? { index: false, follow: true } : undefined
}
