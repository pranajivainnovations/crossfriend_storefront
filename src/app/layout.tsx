import { Metadata } from "next"
import { Inter, Poppins } from "next/font/google"
import { Suspense } from "react"
import "styles/globals.css"

import AnalyticsScripts from "@modules/analytics/components/analytics-scripts"
import AttributionCapture from "@modules/analytics/components/attribution-capture"
import CookieBanner from "@modules/analytics/components/cookie-banner"
import PageViewTracker from "@modules/analytics/components/page-view-tracker"

import { ENTITY } from "@lib/constants/legal"
import { getSiteSettings } from "@lib/data/site-settings"
import {
  BASE_URL,
  ORGANIZATION_ID,
  WEBSITE_ID,
  jsonLdScriptProps,
} from "@lib/util/seo"

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
})

const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-poppins",
  display: "swap",
})

export const metadata: Metadata = {
  metadataBase: new URL(BASE_URL),
  title: {
    default: "CrossFriend — Make Every Celebration Unforgettable",
    template: "%s | CrossFriend",
  },
  description:
    "Design your cake with AI in seconds, free, and never miss a birthday or anniversary with the free Occasion Calendar.",
  keywords: [
    "celebration shop",
    "party supplies",
    "cakes online",
    "birthday decorations",
    "costumes",
    "anniversary",
    "festival shopping",
    "ai cake design",
    "birthday reminder",
  ],
  authors: [{ name: "CrossFriend" }],
  creator: "CrossFriend",
  openGraph: {
    type: "website",
    locale: "en_IN",
    siteName: "CrossFriend",
    title: "CrossFriend — Make Every Celebration Unforgettable",
    description:
      "Design your cake with AI in seconds, free, and never miss a birthday or anniversary with the free Occasion Calendar.",
  },
  twitter: {
    card: "summary_large_image",
    title: "CrossFriend — Make Every Celebration Unforgettable",
    description:
      "Design your cake with AI in seconds, free, and never miss a birthday or anniversary with the free Occasion Calendar.",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
}

export default async function RootLayout(props: { children: React.ReactNode }) {
  /**
   * sameAs now comes from OPS site settings rather than a compiled-in list, so adding a social
   * account is a form field instead of a deploy. This is the property that tells Google and AI
   * answer engines that this site, the Instagram account and the Google Business Profile are one
   * business — without it each mention is orphaned and none accumulate to the same brand.
   */
  const settings = await getSiteSettings()
  const sameAs = settings.socialLinks.map((link) => link.url)

  /**
   * Site-wide identity. Every other page's structured data references these two by @id rather
   * than repeating the organisation inline, which is what lets Google treat "the seller of this
   * cake" and "the site publishing this page" as the same entity.
   *
   * The SearchAction that used to sit here was removed. It advertised /search to Google, but the
   * search feature is switched off in store.config.json and no MeiliSearch instance is configured
   * — so the page it pointed at answers every query with nothing. Telling a crawler about a search
   * endpoint that returns no results is worse than telling it nothing. Restore this when search
   * actually works.
   */
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      "@id": ORGANIZATION_ID,
      name: "CrossFriend",
      /**
       * The brand-to-entity link, in the form a machine reads.
       *
       * The footer, /about and the Terms all state this in prose; these fields are the same claim
       * as structured data, and it earns its place twice over. A knowledge graph needs it to
       * resolve CrossFriend and PRANAJIVA INNOVATIONS as one entity rather than two — the exact
       * problem that got a DLT header application refused. And "Cross Friend" as two words is a
       * spelling Google still holds from an earlier version of this site; alternateName is how that
       * orphaned variant gets reattached to this entity instead of quietly competing with it.
       *
       * legalName is the CIN-registered spelling, character for character. identifier carries the
       * CIN, which is the only globally unique handle this company has.
       */
      legalName: ENTITY.legalName,
      alternateName: ["Cross Friend", "CrossFriend.in"],
      foundingDate: "2026-03-27",
      identifier: {
        "@type": "PropertyValue",
        propertyID: "CIN",
        value: ENTITY.cin,
      },
      url: BASE_URL,
      description:
        "Cakes, decorations, gifts and costumes for every celebration, from local bakers and makers.",
      areaServed: { "@type": "Country", name: "India" },
      // Only when there is something to point at: `sameAs: []` asserts "this brand exists nowhere
      // else", which is a worse claim than saying nothing.
      ...(sameAs.length ? { sameAs } : {}),
      address: {
        "@type": "PostalAddress",
        addressLocality: "Ghaziabad",
        addressRegion: "Uttar Pradesh",
        postalCode: "201016",
        addressCountry: "IN",
      },
      contactPoint: {
        "@type": "ContactPoint",
        contactType: "customer support",
        // From settings, so a support number changed in OPS is corrected in the structured data
        // too — otherwise the markup keeps telling search engines an old number indefinitely.
        email: settings.supportEmail,
        telephone: settings.supportPhone,
        areaServed: "IN",
        availableLanguage: ["en", "hi"],
      },
    },
    {
      /**
       * The physical, findable business — distinct from the Organization above, which is the legal
       * entity and brand.
       *
       * Why both: an Organization with a PostalAddress asserts "this company has a registered
       * address"; it does not make the business eligible for the local results and map placements
       * that "cake delivery in ghaziabad" actually returns. For a business whose whole fulfilment
       * story is a short list of pincodes, those results are the ones worth appearing in.
       *
       * areaServed lists the districts OPS has actually launched, not an aspiration. It is stated
       * as three named places rather than "India" for the same reason every delivery claim on this
       * site was rewritten: the studio is free nationwide, delivery is not, and structured data is
       * exactly where an unbacked claim gets read literally and repeated by machines. This is a
       * hardcoded mirror of baker_network.pincode_service_status — when a new district launches,
       * this list needs updating with it.
       */
      "@context": "https://schema.org",
      "@type": "LocalBusiness",
      "@id": `${BASE_URL}/#localbusiness`,
      name: "CrossFriend",
      parentOrganization: { "@id": ORGANIZATION_ID },
      url: BASE_URL,
      description:
        "Custom and ready-to-order cakes from local bakers, plus a free AI cake design studio.",
      address: {
        "@type": "PostalAddress",
        addressLocality: "Ghaziabad",
        addressRegion: "Uttar Pradesh",
        postalCode: "201016",
        addressCountry: "IN",
      },
      areaServed: [
        { "@type": "City", name: "Ghaziabad" },
        { "@type": "City", name: "Noida" },
        { "@type": "City", name: "Lucknow" },
      ],
      email: settings.supportEmail,
      telephone: settings.supportPhone,
      priceRange: "₹₹",
    },
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      "@id": WEBSITE_ID,
      name: "CrossFriend",
      url: BASE_URL,
      description:
        "Design your cake with AI in seconds, free, and never miss a birthday or anniversary with the free Occasion Calendar.",
      publisher: { "@id": ORGANIZATION_ID },
      inLanguage: "en-IN",
    },
  ]

  // en-IN rather than bare `en`: the regional variant is what marks this as an Indian site, and it
  // has to agree with the "inLanguage": "en-IN" already asserted in the WebSite schema above. The
  // two disagreeing is a contradiction that resolves in nobody's favour.
  return (
    <html lang="en-IN" data-mode="light">
      <head>
        <script {...jsonLdScriptProps(jsonLd)} />
        {/* Consent defaults and gtag.js. Renders nothing at all unless a measurement ID is
            configured, which is what keeps local and preview builds out of production reporting. */}
        <AnalyticsScripts />
      </head>
      <body className={`${inter.variable} ${poppins.variable} font-sans`}>
        <main className="relative">{props.children}</main>

        {/*
          useSearchParams() opts a route out of static rendering unless it sits inside a Suspense
          boundary. Every page here is already dynamic, but the boundary keeps that a property of
          this component rather than something the tracker imposes on the whole tree — and it means
          adding a static page later does not silently become dynamic because of analytics.
        */}
        <Suspense fallback={null}>
          <PageViewTracker />
        </Suspense>

        <CookieBanner />
        <AttributionCapture />
      </body>
    </html>
  )
}
