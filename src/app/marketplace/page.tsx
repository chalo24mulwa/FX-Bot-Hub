import type { Metadata } from "next";
import { MarketplaceListing, marketplaceListingMetadata, type SearchParams } from "@/features/marketplace/listing";

// Listings + search params vary per request; never prerender statically.
export const dynamic = "force-dynamic";

interface MarketplacePageProps {
  searchParams: Promise<SearchParams>;
}

export async function generateMetadata({ searchParams }: MarketplacePageProps): Promise<Metadata> {
  return marketplaceListingMetadata(searchParams);
}

export default function MarketplacePage({ searchParams }: MarketplacePageProps) {
  return <MarketplaceListing searchParams={searchParams} />;
}
