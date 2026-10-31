import { serializeJsonLd, type JsonLdNode } from "@/lib/seo/jsonld";

/** Renders one or more JSON-LD blocks as a plain <script> (server-rendered, so crawlers see it without running JavaScript). */
export function JsonLd({ data }: { data: JsonLdNode | JsonLdNode[] }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
