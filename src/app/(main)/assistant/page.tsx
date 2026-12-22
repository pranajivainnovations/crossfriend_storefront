import type { Metadata } from "next"
import Link from "next/link"

import { OCCASION_CALENDAR_FAQ } from "@lib/constants/faq"
import { getCustomer } from "@lib/data"
import { listReminders } from "@lib/data/reminders"
import { absoluteUrl, breadcrumbJsonLd, DEFAULT_OG_IMAGE, faqJsonLd, jsonLdScriptProps } from "@lib/util/seo"
import ReminderManager from "@modules/assistant/components/reminder-manager"
import FaqSection from "@modules/common/components/faq-section"

/**
 * CrossFriend Personal Assistant.
 *
 * ── Why this is the Assistant and not "Reminders" ──────────────────────────────────────────────
 * The name is the strategy. Reminders are the first capability of a personal assistant, not the
 * product — and what it becomes later (tell me what's coming up, help me prepare, help me act) only
 * makes sense under a name that was never "the reminder page". Calling it that today would be the
 * cheapest possible decision and the most expensive to undo, because by then people would know it by
 * that name.
 *
 * The test the whole thing is built against: if AI Cake Studio disappeared tomorrow, this page
 * should still make complete sense. Nothing here mentions a cake.
 *
 * ── Why it is useful before it is clever ───────────────────────────────────────────────────────
 * There is no intelligence in this version at all, deliberately. A reminder that arrives reliably is
 * worth more than one that is cleverly worded and occasionally missing — and trust earned by being
 * dull is what makes the later capabilities welcome rather than creepy.
 */
/* The template in app/layout.tsx appends "| CrossFriend"; the old title carried it too, so it showed twice. */
const TITLE = "Occasion Calendar — Never Miss a Birthday or Anniversary"
const DESCRIPTION =
  "Save birthdays, anniversaries and celebrations once. CrossFriend's free Occasion Calendar reminds you on the day or up to two weeks before, every year."

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/assistant" },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: absoluteUrl("/assistant"),
    type: "website",
    images: [DEFAULT_OG_IMAGE],
  },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: [DEFAULT_OG_IMAGE.url] },
}

export const dynamic = "force-dynamic"

export default async function AssistantPage() {
  const customer = await getCustomer().catch(() => null)

  return (
    <main className="min-h-screen bg-slate-50">
      {/* Describes only the public explanation below — never anybody's saved dates, which are
          rendered for the signed-in owner alone and are not in this markup. */}
      <script
        {...jsonLdScriptProps([
          breadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "Occasion Calendar", path: "/assistant" },
          ]),
          faqJsonLd(OCCASION_CALENDAR_FAQ),
          {
            "@context": "https://schema.org",
            "@type": "WebApplication",
            name: "CrossFriend Occasion Calendar",
            url: absoluteUrl("/assistant"),
            applicationCategory: "LifestyleApplication",
            operatingSystem: "Any",
            browserRequirements: "Requires JavaScript; reminders need browser notifications switched on",
            description: DESCRIPTION,
            isAccessibleForFree: true,
            offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
          },
        ])}
      />
      <div className="content-container py-8 small:py-12">
        <header className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-cf-purple-600">
            Your Assistant
          </p>
          <h1 className="mt-2 text-2xl font-bold text-slate-900 small:text-3xl">
            Occasion Calendar
          </h1>
          <p className="mt-1 text-base font-semibold text-slate-700">Never miss what matters</p>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Tell CrossFriend the dates you care about. We&rsquo;ll remind you in time to actually do
            something about them.
          </p>
        </header>

        <div className="mt-8 max-w-2xl">
          {customer ? (
            <Reminders />
          ) : (
            /* Signed out is a normal state, not an error. The page still explains what it is for,
               because somebody arriving from a link needs to know what they would be signing in to
               rather than being bounced to a login form with no context. */
            <div className="rounded-2xl border border-cf-purple-200 bg-white p-6 text-center">
              <p className="text-4xl" aria-hidden="true">
                🗓️
              </p>
              <p className="mt-3 text-sm font-bold text-slate-900">
                Sign in to start remembering
              </p>
              <p className="mx-auto mt-1 max-w-sm text-xs text-slate-500">
                Your reminders are yours alone — they&rsquo;re tied to your account so they follow you
                between your phone and your laptop.
              </p>
              <Link
                href="/account"
                className="mt-4 inline-block rounded-xl bg-cf-purple-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-cf-purple-700"
              >
                Sign in
              </Link>
            </div>
          )}
        </div>

        {/* Public explanation: the same for every visitor, signed in or not, so it is what a crawler
            reads. Personal dates never appear outside the block above. */}
        <section className="mt-12 max-w-2xl" aria-labelledby="how-heading">
          <h2 id="how-heading" className="text-lg font-bold text-slate-900">
            How the Occasion Calendar works
          </h2>
          <ol className="mt-4 grid gap-3 text-sm leading-relaxed text-slate-600">
            <li className="rounded-xl bg-white p-4">
              <strong className="text-slate-900">1. Save a date.</strong> A birthday, an anniversary,
              a festival you celebrate — give it a name and a date.
            </li>
            <li className="rounded-xl bg-white p-4">
              <strong className="text-slate-900">2. Choose when to hear about it.</strong> On the day,
              or 1, 3, 7 or 14 days before — once, or every year.
            </li>
            <li className="rounded-xl bg-white p-4">
              <strong className="text-slate-900">3. Get a reminder in time.</strong> Switch on
              notifications on your phone or computer and the reminder arrives there.
            </li>
          </ol>
          <p className="mt-4 text-sm text-slate-600">
            It&rsquo;s free, and it works whether or not you ever order anything.
          </p>
        </section>
      </div>
      <FaqSection entries={OCCASION_CALENDAR_FAQ} title="Occasion Calendar — common questions" />
    </main>
  )
}

/** Split out so the reminder fetch only happens for a signed-in visitor. */
async function Reminders() {
  const reminders = await listReminders()
  return <ReminderManager reminders={reminders} />
}
