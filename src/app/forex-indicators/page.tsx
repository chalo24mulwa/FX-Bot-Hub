import type { Metadata } from "next";
import { MarketplaceListing, marketplaceListingMetadata, type ListingPreset, type SearchParams } from "@/features/marketplace/listing";

// Forex indicators: a clean, search-friendly URL for a marketplace view that used to live only at a query-string address (the header's
// links still use that address and now canonicalise here). Same listing, same filters, same data as /marketplace.
export const dynamic = "force-dynamic";

const PRESET: ListingPreset = { type: "INDICATOR", basePath: "/forex-indicators" };

interface PageProps {
  searchParams: Promise<SearchParams>;
}

export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  return marketplaceListingMetadata(searchParams, PRESET);
}

export default function Page({ searchParams }: PageProps) {
  return <MarketplaceListing searchParams={searchParams} preset={PRESET} />;
}
