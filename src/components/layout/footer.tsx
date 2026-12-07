import Image from "next/image";
import Link from "next/link";
import { PRIMARY_NAV } from "@/config/navigation";

export function Footer() {
  return (
    <footer className="border-t border-slate-200 bg-slate-50">
      <div className="mx-auto grid max-w-7xl grid-cols-2 gap-8 px-4 py-10 sm:px-6 md:grid-cols-4">
        <div className="col-span-2 md:col-span-1">
          <p>
            <Image
              src="/brand/nuru-markets-logo.png"
              alt="Nuru Markets"
              width={900}
              height={153}
              sizes="200px"
              className="h-8 w-auto"
            />
          </p>
          <p className="mt-2 text-sm text-slate-500">
            A marketplace for Forex Expert Advisors, indicators, and trading tools.
          </p>
        </div>

        {PRIMARY_NAV.map((group) => (
          <div key={group.label}>
            <p className="text-sm font-semibold text-slate-900">{group.label}</p>
            <ul className="mt-2 space-y-1">
              {group.links.slice(0, 6).map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="text-sm text-slate-500 hover:text-slate-900">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {/* pb-20 below lg: leaves room for the floating "Get Our App" button so it never sits over the legal links */}
      <div className="flex flex-col items-center gap-2 border-t border-slate-200 px-4 py-4 pb-20 text-center text-xs text-slate-400 sm:px-6 lg:pb-4">
        <nav aria-label="Legal" className="flex flex-wrap justify-center gap-x-4 gap-y-1">
          <Link href="/privacy" className="hover:text-slate-700">
            Privacy Policy
          </Link>
          <Link href="/terms" className="hover:text-slate-700">
            Terms of Use
          </Link>
          <Link href="/download" className="hover:text-slate-700">
            Get the app
          </Link>
          <Link href="/account-deletion" className="hover:text-slate-700">
            Delete your account
          </Link>
        </nav>
        <p>© {new Date().getFullYear()} Nuru Markets. All rights reserved.</p>
      </div>
    </footer>
  );
}
