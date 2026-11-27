import * as React from "react";
import Link from "next/link";
import { PhoneCall } from "lucide-react";
import { Disclaimer } from "@/components/shared/disclaimer";
import { PUBLIC_UI_I18N, withLang, type AlertLang } from "@/lib/i18n-alerts";
import { EMERGENCY_NUMBERS } from "@/lib/emergency-numbers";

export function parsePublicLang(raw?: string | null): AlertLang {
  return raw === "en" ? "en" : "mr";
}

interface PublicShellProps {
  lang: AlertLang;
  currentPath: string;
  children: React.ReactNode;
}

export function PublicShell({ lang, currentPath, children }: PublicShellProps) {
  const ui = PUBLIC_UI_I18N[lang];

  const navItems = [
    { href: "/public", label: ui.navHome },
    { href: "/public/map", label: ui.navMap },
    { href: "/public/risk", label: ui.navRisk },
    { href: "/public/shelters", label: ui.navShelters },
    { href: "/public/alerts", label: ui.navAlerts },
    { href: "/public/safety", label: ui.navSafety },
    { href: "/public/sos", label: ui.navSos },
  ];

  const coreNumbers = EMERGENCY_NUMBERS.slice(0, 4);

  return (
    <>
      <header className="sticky top-0 z-[1100] border-b border-zinc-200 bg-white">
        <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between gap-3 px-4 md:px-6">
          <Link
            href={withLang("/public", lang)}
            className="flex items-center gap-2 min-w-0 rounded-[6px]"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] bg-zinc-900 text-xs font-bold text-white flex-shrink-0">
              D
            </span>
            <div className="min-w-0">
              <span className="block text-sm font-semibold tracking-tight text-zinc-900 truncate">
                DisasterOps
              </span>
              <span className="hidden sm:block text-[11px] text-zinc-500 truncate leading-none">
                Pune Division
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2 flex-shrink-0">
            <div
              role="group"
              aria-label="Language toggle"
              className="inline-flex rounded-[6px] border border-zinc-200 bg-zinc-50 p-0.5 text-xs"
            >
              <Link
                href={withLang(currentPath, "mr")}
                className={`rounded-[4px] px-2.5 py-1 font-medium transition-colors leading-relaxed ${
                  lang === "mr"
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-700 hover:text-zinc-900"
                }`}
              >
                मराठी
              </Link>
              <Link
                href={withLang(currentPath, "en")}
                className={`rounded-[4px] px-2.5 py-1 font-medium transition-colors ${
                  lang === "en"
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-700 hover:text-zinc-900"
                }`}
              >
                English
              </Link>
            </div>

            <Link
              href="/login"
              className="inline-flex h-8 items-center justify-center rounded-[6px] border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-900 hover:bg-zinc-50 transition-colors whitespace-nowrap"
            >
              {ui.signIn}
            </Link>
          </div>
        </div>

        <nav
          aria-label="Public portal navigation"
          className="border-t border-zinc-100 bg-white"
        >
          <div className="mx-auto flex max-w-[1280px] items-center gap-1 overflow-x-auto px-4 md:px-6 py-1.5">
            {navItems.map((item) => {
              const active =
                item.href === "/public"
                  ? currentPath === "/public"
                  : currentPath === item.href || currentPath.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={withLang(item.href, lang)}
                  aria-current={active ? "page" : undefined}
                  className={`rounded-[6px] px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors leading-relaxed ${
                    active
                      ? "bg-zinc-900 text-white"
                      : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        </nav>
      </header>

      <main className="flex-1 mx-auto w-full max-w-[1280px] px-4 py-5 md:px-6 md:py-6 space-y-6">
        {children}
      </main>

      <footer className="border-t border-zinc-200 bg-white mt-auto">
        <div className="mx-auto max-w-[1280px] px-4 py-5 md:px-6 space-y-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-zinc-700">
            <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-900">
              <PhoneCall className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
              {lang === "mr" ? "आपत्कालीन क्रमांक:" : "Emergency Numbers:"}
            </span>
            {coreNumbers.map((n) => (
              <a
                key={n.id}
                href={`tel:${n.number}`}
                className="inline-flex items-center gap-1 rounded-[4px] border border-zinc-200 bg-zinc-50 px-2 py-0.5 font-medium text-zinc-900 hover:bg-zinc-100 tabular-nums"
              >
                <span>{n.number}</span>
                <span className="text-zinc-500 font-normal">
                  ({lang === "mr" ? n.labelMr : n.labelEn})
                </span>
              </a>
            ))}
          </div>
          <Disclaimer />
        </div>
      </footer>
    </>
  );
}
