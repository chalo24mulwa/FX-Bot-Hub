import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withAuthorization } from "@/lib/authorization";
import { checkRateLimit, clientIp } from "@/lib/security/rate-limit";
import { isSearchEntityType, searchService } from "@/lib/search";
import { MAX_SEARCH_QUERY_LENGTH } from "@/lib/search/terms";
import { track } from "@/lib/analytics/track";
import { auth } from "@/lib/auth";

const querySchema = z.object({
  q: z.string().trim().min(1).max(MAX_SEARCH_QUERY_LENGTH),
  types: z
    .string()
    .optional()
    .transform((v) => v?.split(",").filter(isSearchEntityType)),
  limit: z.coerce.number().int().min(1).max(50).optional(),
  suggest: z.string().optional(),
});

/**
 * Site-wide search — GET, unauthenticated (a public search box doesn't need a session), rate-limited by IP since it
 * has no other natural key. `limit` is per result type. `suggest=1` marks the search box's as-you-type lookups:
 * they are not recorded as SEARCH analytics events (only a submitted search is), and they have a separate,
 * roomier rate-limit bucket because one typed query fires several of them.
 */
export async function GET(request: NextRequest) {
  return withAuthorization(async () => {
    const { searchParams } = new URL(request.url);
    const parsed = querySchema.safeParse({
      q: searchParams.get("q") ?? "",
      types: searchParams.get("types") ?? undefined,
      limit: searchParams.get("limit") ?? undefined,
      suggest: searchParams.get("suggest") ?? undefined,
    });
    if (!parsed.success) {
      return NextResponse.json({ error: "Enter 1 to 100 characters to search." }, { status: 400 });
    }
    const { q, types, limit, suggest } = parsed.data;
    const isSuggest = suggest === "1";

    await checkRateLimit(clientIp(request), {
      bucket: isSuggest ? "search:suggest" : "search:query",
      limit: isSuggest ? 120 : 60,
      windowSeconds: 60,
    });

    const results = await searchService.search(q, { types, limit });

    if (!isSuggest) {
      const session = await auth();
      void track({ type: "SEARCH", userId: session?.user.id, metadata: { query: q, resultCount: results.length } });
    }

    return NextResponse.json({ query: q, results }, { headers: { "Cache-Control": "no-store" } });
  });
}
