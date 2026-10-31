import { pageMetadata } from "@/lib/seo/site";
import { JsonLd } from "@/components/seo/json-ld";
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";
import { resolveSiteUrl } from "@/lib/site-url";
import type { Metadata } from "next";
import { getEvents } from "@/services/calendar/calendar-service";
import { getRecentAndUpcomingRange } from "@/lib/calendar/date-ranges";
import { DEFAULT_CALENDAR_TIMEZONE } from "@/lib/calendar/timezone";
import { CalendarTable } from "@/components/calendar/calendar-table";
import { CalendarAttribution } from "@/components/calendar/calendar-attribution";

export const dynamic = "force-dynamic";

interface CurrencyCalendarPageProps {
  params: Promise<{ currency: string }>;
}

export async function generateMetadata({ params }: CurrencyCalendarPageProps): Promise<Metadata> {
  const { currency } = await params;
  const code = currency.toUpperCase();
  return pageMetadata({
    title: `${code} Economic Calendar — ${code} News & Events`,
    description: `Live ${code} economic calendar: upcoming and recent ${code} releases and central-bank decisions, with impact level, forecast, previous and actual figures.`,
    path: `/calendar/${currency.toLowerCase()}`,
    // Only real three-letter currencies are worth indexing ("GLOBAL" collects events that have no single currency).
    noindex: !/^[A-Z]{3}$/.test(code),
  });
}

export default async function CurrencyCalendarPage({ params }: CurrencyCalendarPageProps) {
  const { currency } = await params;
  const code = currency.toUpperCase();

  const { from, to } = getRecentAndUpcomingRange();
  const { items, total } = await getEvents({ from, to, currencies: [code], pageSize: 250 });

  return (
    <main className="mx-auto max-w-6xl flex-1 px-6 py-12">
      <JsonLd data={breadcrumbJsonLd(resolveSiteUrl().replace(/\/$/, ""), [{ name: "Economic Calendar", path: "/calendar" }, { name: `${code} Economic Calendar` }])} />
      <h1 className="text-2xl font-semibold text-slate-900">{code} News Calendar</h1>
      <p className="mt-1 text-sm text-slate-500">
        {total} event{total === 1 ? "" : "s"} — last 7 days through next 14 days
      </p>
      <CalendarTable events={items} timezone={DEFAULT_CALENDAR_TIMEZONE} />
      <CalendarAttribution className="mt-8" />
    </main>
  );
}
