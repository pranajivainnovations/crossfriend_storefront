import type { StoreGetProductsParams } from "@medusajs/medusa"
import type { Metadata } from "next"
import { cache } from "react"

import {
  getCategoryByHandle,
  getCollectionByHandle,
  getCollectionsList,
  getProductsList,
  listCategories,
  resolveProductTypeId,
} from "@lib/data"
import { listMarketplaceProducts } from "@lib/data/marketplace"
import { getTaxonomy } from "@lib/data/taxonomy"

/**
 * Which listing page is being asked about. Each page answers for ITSELF: one published product
 * makes only the pages that actually show it indexable, never every empty listing on the site.
 */
export type Listing =
  | { kind: "store" }
  | { kind: "ready"; category?: string }
  | { kind: "occasion"; slug: string }
  | { kind: "occasions" }
  | { kind: "collection"; handle: string }
  | { kind: "collections" }
  | { kind: "category"; handles: string[] }
  | { kind: "categories" }

/**
 * CrossFriend products matching a filter. Routed through getProductsList so it inherits the
 * CrossFriend sales-channel filter (the sitemap counts the same way): PranaJiva's stock must never
 * make a CrossFriend page look populated. One row fetched; Medusa computes the count. Errors throw.
 * Keyed by a JSON string so React's per-request cache can dedupe it.
 */
const countWhere = cache(async (query: string): Promise<number> => {
  const params = JSON.parse(query) as StoreGetProductsParams
  const { response } = await getProductsList({ queryParams: { ...params, limit: 1 } })
  return response.count
})
const count = (params: StoreGetProductsParams) => countWhere(JSON.stringify(params))

/** Same rule as the sitemap: an occasion shows one section per mapped product type. */
async function occasionHasProducts(slug: string): Promise<boolean> {
  const { matrix } = await getTaxonomy()
  for (const value of matrix?.[slug] ?? []) {
    const typeId = await resolveProductTypeId(value)
    if (typeId && (await count({ type_id: [typeId] })) > 0) return true
  }
  return false
}

async function collectionHasProducts(id: string): Promise<boolean> {
  return (await count({ collection_id: [id] })) > 0
}

async function decide(listing: Listing): Promise<boolean> {
  switch (listing.kind) {
    case "store":
      return (await count({})) > 0
    case "ready":
      // The exact query the page itself renders from.
      return (await listMarketplaceProducts({ categoryHandle: listing.category, limit: 1 })).count > 0
    case "occasion":
      return occasionHasProducts(listing.slug)
    case "occasions": {
      const { occasions } = await getTaxonomy()
      for (const o of occasions ?? []) if (await occasionHasProducts(o.handle)) return true
      return false
    }
    case "collection": {
      const collection = await getCollectionByHandle(listing.handle)
      return collection ? collectionHasProducts(collection.id) : false
    }
    case "collections": {
      const { collections } = await getCollectionsList(0, 100)
      for (const c of collections ?? []) if (c.handle && (await collectionHasProducts(c.id))) return true
      return false
    }
    case "category": {
      const { product_categories } = await getCategoryByHandle(listing.handles)
      const leaf = product_categories?.[product_categories.length - 1]
      if (!leaf) return false
      const ids = [leaf.id, ...(leaf.category_children ?? []).map((c) => c.id)]
      return (await count({ category_id: ids })) > 0
    }
    case "categories": {
      const categories = (await listCategories()) ?? []
      for (const c of categories) if (c.handle && !c.parent_category_id && (await count({ category_id: [c.id] })) > 0) return true
      return false
    }
  }
}

/**
 * True / false for this page, or null when the backend could not say. Cached per request, so the
 * metadata and the page body share one answer.
 */
export const listingHasProducts = cache(async (key: string): Promise<boolean | null> => {
  try {
    return await decide(JSON.parse(key) as Listing)
  } catch {
    return null
  }
})
export const hasProducts = (listing: Listing) => listingHasProducts(JSON.stringify(listing))

/**
 * An empty listing stays reachable but out of the index: an empty grid is what Google calls thin,
 * and that judgement is sticky. `follow` stays on so links through it still count. Unknown changes
 * nothing — a backend hiccup must never de-index a page.
 */
export async function emptyListingRobots(listing: Listing): Promise<Metadata["robots"] | undefined> {
  return (await hasProducts(listing)) === false ? { index: false, follow: true } : undefined
}
