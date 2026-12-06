import type { ReactNode } from "react";
import Link from "next/link";

export interface LegalSection {
  id: string;
  title: string;
  /** Paragraphs and bullet lists, in order. */
  blocks: ({ p: ReactNode } | { ul: ReactNode[] })[];
}

/** Shared shell for the privacy policy, terms and account-deletion pages: one readable column, a contents list, no marketing. */
export function LegalDocument({
  title,
  updated,
  intro,
  sections,
}: {
  title: string;
  updated: string;
  intro: ReactNode;
  sections: LegalSection[];
}) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6 sm:py-14">
      <nav aria-label="Breadcrumb" className="text-sm text-slate-500">
        <Link href="/" className="hover:text-slate-900">
          Home
        </Link>{" "}
        / <span className="text-slate-700">{title}</span>
      </nav>
      <h1 className="mt-4 text-3xl font-semibold tracking-tight text-slate-900">{title}</h1>
      <p className="mt-2 text-sm text-slate-500">Last updated {updated}</p>
      <div className="mt-6 text-slate-700">{intro}</div>

      <nav aria-label="Contents" className="mt-8 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <p className="text-sm font-semibold text-slate-900">On this page</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
          {sections.map((s) => (
            <li key={s.id}>
              <a href={`#${s.id}`} className="text-emerald-700 hover:underline">
                {s.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      {sections.map((section) => (
        <section key={section.id} id={section.id} className="mt-10 scroll-mt-24">
          <h2 className="text-xl font-semibold text-slate-900">{section.title}</h2>
          <div className="mt-3 space-y-3 text-slate-700">
            {section.blocks.map((block, i) =>
              "p" in block ? (
                <p key={i}>{block.p}</p>
              ) : (
                <ul key={i} className="list-disc space-y-1.5 pl-6">
                  {block.ul.map((item, j) => (
                    <li key={j}>{item}</li>
                  ))}
                </ul>
              ),
            )}
          </div>
        </section>
      ))}
    </main>
  );
}
