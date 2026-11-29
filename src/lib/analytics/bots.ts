/**
 * Pure: does this User-Agent belong to a crawler, monitor or script rather than a person's browser? Search-engine and
 * link-preview crawlers fetch pages constantly; counting them as product/calendar views inflated the analytics and made every
 * crawl write to the database. Deliberately conservative: only well-known bot markers, and an empty User-Agent header (scripts).
 * No request at all (null) is not treated as a bot. "HeadlessChrome" is deliberately not on the list: the end-to-end suite runs
 * in it and asserts on tracked views.
 * Unit-tested in analytics.test.ts.
 */
const BOT_PATTERN =
  /bot\b|bot\/|crawler|spider|slurp|bingpreview|facebookexternalhit|embedly|quora link preview|whatsapp|telegrambot|discordbot|slackbot|linkedinbot|pinterest|vkshare|w3c_validator|lighthouse|pagespeed|chrome-lighthouse|phantomjs|uptime|pingdom|statuscake|monitor|curl\/|wget\/|python-requests|python-urllib|go-http-client|node-fetch|axios\/|okhttp|java\/|libwww|httpclient|scrapy|ahrefs|semrush|mj12|dotbot|petalbot|bytespider|gptbot|claudebot|ccbot|amazonbot|applebot|yandex|baiduspider|duckduckbot|seznambot|sogou|exabot/i;

export function isLikelyBot(userAgent: string | null | undefined): boolean {
  if (userAgent === null || userAgent === undefined) return false;
  if (!userAgent.trim()) return true;
  return BOT_PATTERN.test(userAgent);
}

/** The current request's User-Agent ("" when the request sent none), or null outside a request (scripts, background work). */
export async function currentUserAgent(): Promise<string | null> {
  try {
    const { headers } = await import("next/headers");
    return (await headers()).get("user-agent") ?? "";
  } catch {
    return null;
  }
}
