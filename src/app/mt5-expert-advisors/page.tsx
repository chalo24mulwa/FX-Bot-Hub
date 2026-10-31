import type { Metadata } from "next";
import { MarketplaceListing, marketplaceListingMetadata, type ListingPreset, type SearchParams } from "@/features/marketplace/listing";

// MT5 Expert Advisors: a clean, search-friendly URL for a marketplace view that used to live only at a query-string address (the header's
// links still use that address and now canonicalise here). Same listing, same filters, same data as /marketplace.
export const dynamic = "force-dynamic";

const PRESET: ListingPreset = { platform: "MT5", type: "EA", basePath: "/mt5-expert-advisors" };

interface PageProps {
  searchParams: Promise<SearchParams>;
}

export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  return marketplaceListingMetadata(searchParams, PRESET);
}

export default function Page({ searchParams }: PageProps) {
  return <MarketplaceListing searchParams={searchParams} preset={PRESET} />;
}
