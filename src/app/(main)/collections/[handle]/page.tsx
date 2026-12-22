import { emptyListingRobots } from "@lib/data/catalogue-state"
import StudioInvite from "@modules/common/components/studio-invite"
import { Metadata } from "next"
import { notFound } from "next/navigation"

import {
  getCollectionByHandle,
  getCollectionsList,
} from "@lib/data"
import CollectionTemplate from "@modules/collections/templates"
import { SortOptions } from "@modules/store/components/refinement-list/sort-products"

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

type Props = {
  params: { handle: string }
  searchParams: {
    page?: string
    sortBy?: SortOptions
  }
}

export const PRODUCT_LIMIT = 12

async function baseMetadata({ params }: Props): Promise<Metadata> {
  const collection = await getCollectionByHandle(params.handle)

  // Empty metadata, not notFound() — see the note in products/[handle]/page.tsx. notFound() here
  // renders the 404 page with a 200 status, which Search Console files as a Soft 404. The page
  // component below calls notFound() for the same condition and sets a real 404.
  if (!collection) {
    return {}
  }

  const metadata = {
    title: collection.title,
    description: `Shop the ${collection.title} collection on CrossFriend — cakes, gifts and celebration products from local bakers and makers.`,
    alternates: { canonical: `/collections/${params.handle}` },
  } as Metadata

  return metadata
}

async function CollectionPage({ params, searchParams }: Props) {
  const { sortBy, page } = searchParams

  const collection = await getCollectionByHandle(params.handle).then(
    (collection) => collection
  )

  if (!collection) {
    notFound()
  }

  return (
    <CollectionTemplate
      collection={collection}
      page={page}
      sortBy={sortBy}
    />
  )
}

/** Adds the empty-catalogue noindex (lib/data/catalogue-state.ts) to the page's own metadata. */
export async function generateMetadata(props: Parameters<typeof baseMetadata>[0]): Promise<Metadata> {
  const [base, robots] = await Promise.all([baseMetadata(props), emptyListingRobots({ kind: "collection", handle: props.params.handle })])
  return robots ? { ...base, robots } : base
}

/** While this page is empty, the AI Cake Studio comes before the empty grid (StudioInvite renders nothing once it has products). */
export default async function WithStudioInvite(props: Parameters<typeof CollectionPage>[0]) {
  return (
    <>
      <StudioInvite listing={{ kind: "collection", handle: props.params.handle }} occasion={undefined} />
      <CollectionPage {...props} />
    </>
  )
}
