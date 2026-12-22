import { Product } from "@medusajs/medusa"
import { Metadata } from "next"

import { getCollectionsList, getProductsList, getRegion } from "@lib/data"
import { getOccasions } from "@lib/data/dynamic"
import FeaturedProducts from "@modules/home/components/featured-products"
import Hero from "@modules/home/components/hero"
import TrustBar from "@modules/home/components/trust-bar"
import OccasionCalendarPromo from "@modules/home/components/occasion-calendar-promo"
import OccasionGrid from "@modules/home/components/occasion-grid"
import CategoryStrip from "@modules/home/components/category-strip"
import HowItWorks from "@modules/home/components/how-it-works"
import CtaBanner from "@modules/home/components/cta-banner"
import { getSiteSettings } from "@lib/data/site-settings"
import { BASE_URL } from "@lib/util/seo"
// IntentPaths is retired: the hero now carries both intents itself — the prompt bar is the Studio
// path and "browse cakes ready to order" is the shop path. Two cards restating that immediately
// below the hero asked the same question twice.
import MarketplacePreview from "@modules/home/components/marketplace-preview"
import LocalBakers from "@modules/home/components/local-bakers"
import { ProductCollectionWithPreviews } from "types/global"
import { cache, Suspense } from "react"

/**
 * Dynamic, but not cache-hostile.
 *
 * force-dynamic is back because this page fetches catalogue data through the Medusa client and
 * touches no cookies, so without it Next prerenders it during `next build`. That works locally,
 * where MEDUSA_BACKEND_URL points at the live backend, and fails inside Docker, where it points at
 * localhost:9001 and nothing is listening — which is exactly how it broke the image build.
 *
 * fetchCache is set explicitly because force-dynamic otherwise implies `force-no-store` for every
 * fetch in the route, layouts included. That is what previously stopped getSiteSettings,
 * getAnnouncement and getTaxonomy from ever caching despite each asking for `revalidate: 60`.
 * "default-cache" keeps rendering per-request while letting those honour their own revalidate.
 */
export const dynamic = "force-dynamic"
export const fetchCache = "default-cache"

export const metadata: Metadata = {
  alternates: { canonical: "/" },
  // `absolute` bypasses the root layouts `%s | CrossFriend` template. Without it this title,
  // which already opens with the brand, renders as
  //   CrossFriend - Make Every Celebration Unforgettable | CrossFriend
  // at 64 characters - past the ~60 Google shows, and spending the overflow on the brand name a
  // second time. Every other page title is bare and correctly gets the suffix appended.
  title: { absolute: "CrossFriend — Make Every Celebration Unforgettable" },
  description:
    // Leads with the two free tools; the old line promised same-day delivery before anything was for sale.
    "Design your cake with AI in seconds, free — and never miss a birthday or anniversary with the free Occasion Calendar. Celebrations made easy with CrossFriend.",
  keywords: [
    "celebration",
    "birthday party",
    "cakes",
    "decorations",
    "gifts",
    "costumes",
    "party supplies",
    "anniversary",
    "festival",
    "kids party",
    "ai cake design",
  ],
  /**
   * url, siteName and locale are repeated here even though the root layout already sets them.
   *
   * Next does NOT deep-merge openGraph: a page-level block replaces the parent's outright. So
   * declaring only title/description/type here silently dropped og:site_name and og:locale from the
   * most-shared page on the site, and og:url was never set anywhere. The live HTML confirmed it —
   * neither tag was present on the homepage.
   *
   * They matter for what a share card looks like: og:site_name is the small "CrossFriend" label
   * above the headline in a Facebook or LinkedIn preview, and without it the platform falls back to
   * printing the bare domain. og:url is what a scraper treats as the canonical identity of the
   * thing being shared, which keeps likes and shares of crossfriend.in and www.crossfriend.in
   * accumulating to one page rather than two.
   */
  openGraph: {
    title: "CrossFriend — Make Every Celebration Unforgettable",
    description:
      "Design your cake with AI in seconds, free — and never miss a birthday or anniversary with the free Occasion Calendar. Celebrations made easy with CrossFriend.",
    type: "website",
    url: BASE_URL,
    siteName: "CrossFriend",
    locale: "en_IN",
  },
}

const getCollectionsWithProducts = cache(
  async (): Promise<ProductCollectionWithPreviews[] | null> => {
    try {
      // Occasion collections are excluded here, not merely ordered around.
      //
      // Occasions ARE Medusa collections (that is how the taxonomy stores them), so an unfiltered
      // "first 3 collections" call returned Kids Events and Special Moments — which the occasion
      // grid two sections above already shows. The same three names appeared twice on one page
      // under two different headings.
      //
      // Featured means merchandising collections: Fancy Dresses, Corporate Gifting, Love.
      const [{ collections: all }, occasions] = await Promise.all([
        getCollectionsList(0, 20),
        getOccasions(),
      ])

      if (!all) {
        return null
      }

      const occasionHandles = new Set(occasions.map((o) => o.slug.toLowerCase()))
      const collections = all
        .filter((c) => !occasionHandles.has((c.handle ?? "").toLowerCase()))
        .slice(0, 3)

      if (collections.length === 0) {
        return null
    }

    const collectionIds = collections.map((collection) => collection.id)

    await Promise.all(
      collectionIds.map((id) =>
        getProductsList({
          queryParams: { collection_id: [id] },
        })
      )
    ).then((responses) =>
      responses.forEach(({ response, queryParams }) => {
        let collection

        if (collections) {
          collection = collections.find(
            (collection) => collection.id === queryParams?.collection_id?.[0]
          )
        }

        if (!collection) {
          return
        }

        collection.products = response.products as unknown as Product[]
      })
    )

    return collections as unknown as ProductCollectionWithPreviews[]
    } catch (error) {
      return null
    }
  }
)

export default async function Home() {
  // Independent — collections/products and region resolution don't depend on each other, so there's
  // no reason for the remote-DB round trips to happen one after another.
  const [collections, region, settings] = await Promise.all([
    getCollectionsWithProducts(),
    getRegion(),
    getSiteSettings(),
  ])

  if (!collections || !region) {
    return null
  }

  return (
    <>
      {/*
        Order is the design here.

        This page used to be nine sections of near-equal weight — hero, trust bar, intent cards,
        occasions, categories, marketplace, bakers, featured, how-it-works, testimonials, CTA — so
        nothing led and a visitor had no path through it. It now runs:

          1. WHAT THIS IS      the Studio, shown rather than described
          2. WHAT YOU CAN BUY  real products, ready to order
          3. HOW TO NARROW     occasions, then categories
          4. WHO MAKES IT      local bakers — trust, not navigation
          5. REASSURANCE       how it works, then proof

        Each async section streams inside its own Suspense boundary: without one, an async child
        blocks the whole document and the hero — which needs no data — would wait behind a product
        query before anything reached the browser.
      */}
      <Hero />

      {/* Deliberately directly under the hero. Only promises that are true today: no delivery
          or availability claims until there are products and bakers that deliver. */}
      <TrustBar />

      {/* Second only to the Studio hero: the free tool that brings people back. */}
      <OccasionCalendarPromo />

      {/* Real products, as high as the data allows. The hero sells the idea; this proves there is
          a shop behind it. Renders nothing when empty, so an onboarding marketplace shows no
          hollow heading. */}
      <Suspense fallback={<div className="h-96" />}>
        <MarketplacePreview />
      </Suspense>

      {/* Now that they have seen product, help them narrow: first by occasion (why they came),
          then by category (what they want). */}
      <Suspense fallback={<div className="h-96" />}>
        <OccasionGrid />
      </Suspense>

      <Suspense fallback={<div className="h-32" />}>
        <CategoryStrip />
      </Suspense>

      {/* Featured collections sit on a tinted band so the page has a seam here rather than one more
          white section in a run of them. */}
      <div className="bg-cf-warm/40">
        <ul className="flex flex-col">
          <FeaturedProducts collections={collections} region={region} />
        </ul>
      </div>

      {/* Bakers are supply, not navigation — one quiet row, well below the fold. Making them a peer
          of the Studio and the shop would say CrossFriend is a directory, which it is not. */}
      <Suspense fallback={<div className="h-80" />}>
        <LocalBakers />
      </Suspense>

      <HowItWorks />

      {/* Testimonials removed 22 Dec 2026: they were hard-coded, not from real orders, and claimed
          deliveries that had not happened. Bring back only with real customer reviews. */}

      <CtaBanner whatsappNumber={settings.whatsappNumber} />
    </>
  )
}
