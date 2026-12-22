import LocalizedClientLink from "@modules/common/components/localized-client-link"

/**
 * The Occasion Calendar on the homepage, second only to the AI Cake Studio hero.
 *
 * Until the catalogue is live, the two free tools are what CrossFriend offers: the Studio brings
 * people in, the calendar gives them a reason to come back. Plain server HTML so the copy and the
 * links are what a crawler reads; the calendar itself lives at /assistant.
 */
export default function OccasionCalendarPromo() {
  return (
    <section className="content-container py-10 small:py-14" aria-labelledby="occasion-calendar-heading">
      <div className="grid gap-6 rounded-3xl border border-cf-purple-100 bg-white p-6 shadow-sm small:grid-cols-[1.3fr_1fr] small:items-center small:p-10">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-cf-purple-600">Free · Occasion Calendar</p>
          <h2 id="occasion-calendar-heading" className="mt-2 text-2xl font-bold text-slate-900 small:text-3xl">
            Never miss a birthday or anniversary again
          </h2>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-600 small:text-base">
            Save the dates that matter once. CrossFriend reminds you on the day or up to two weeks
            before — every year, on your phone or computer.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <LocalizedClientLink
              href="/assistant"
              className="inline-flex items-center gap-2 rounded-xl bg-cf-purple-600 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-cf-purple-700"
            >
              <span aria-hidden="true">🗓️</span> Open your Occasion Calendar
            </LocalizedClientLink>
            <LocalizedClientLink
              href="/ai-cake-studio"
              className="inline-flex items-center gap-2 rounded-xl border border-cf-purple-200 px-5 py-2.5 text-sm font-bold text-cf-purple-700 transition hover:bg-cf-purple-50"
            >
              <span aria-hidden="true">✨</span> Design a cake with AI
            </LocalizedClientLink>
          </div>
        </div>
        <ul className="grid gap-2 text-sm text-slate-700">
          {[
            ["🎂", "Birthdays", "every year"],
            ["💍", "Anniversaries", "a week before"],
            ["🎉", "Celebrations", "on the day"],
          ].map(([icon, label, when]) => (
            <li key={label} className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3">
              <span className="flex items-center gap-2 font-semibold">
                <span aria-hidden="true">{icon}</span>
                {label}
              </span>
              <span className="text-xs text-slate-500">remind me {when}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
