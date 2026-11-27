import type { Metadata } from "next";
import { PhoneCall, ShieldCheck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { EMERGENCY_NUMBERS } from "@/lib/emergency-numbers";
import {
  HAZARD_LABELS_I18N,
  PUBLIC_UI_I18N,
  SAFETY_TIPS_I18N,
} from "@/lib/i18n-alerts";
import { PublicShell, parsePublicLang } from "@/components/public/public-shell";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Safety & Emergency Numbers",
};

const HAZARD_ORDER = [
  "flood",
  "landslide",
  "fire",
  "earthquake",
  "cyclone",
  "heavy_rain",
] as const;

export default function PublicSafetyPage({
  searchParams,
}: {
  searchParams: { lang?: string };
}) {
  const lang = parsePublicLang(searchParams.lang);
  const ui = PUBLIC_UI_I18N[lang];
  const guides = SAFETY_TIPS_I18N[lang];

  return (
    <PublicShell lang={lang} currentPath="/public/safety">
      <PageHeader
        title={ui.navSafety}
        description={
          lang === "mr"
            ? "आपत्कालीन संपर्क क्रमांक आणि ६ प्रमुख आपत्तींसाठी सुरक्षा सूचना"
            : "Official emergency helpline numbers and concise preparedness steps per hazard"
        }
      />

      <Card className="border-red-200 bg-red-50/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 leading-relaxed">
            <PhoneCall className="h-4 w-4 text-red-600" aria-hidden="true" />
            <span>{lang === "mr" ? "आपत्कालीन मदत क्रमांक" : "Emergency Helplines"}</span>
          </CardTitle>
          <CardDescription className="leading-relaxed">
            {lang === "mr"
              ? "जीवघेण्या परिस्थितीत प्रथम ११२ वर कॉल करा."
              : "Always call 112 first in any life-threatening emergency."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {EMERGENCY_NUMBERS.map((entry) => (
              <a
                key={entry.id}
                href={`tel:${entry.number}`}
                className={`rounded-[8px] border p-3.5 transition-colors block ${
                  entry.primary
                    ? "border-red-300 bg-white hover:bg-red-50"
                    : "border-zinc-200 bg-white hover:bg-zinc-50"
                }`}
              >
                <p className="text-lg font-semibold text-zinc-900 tabular-nums">
                  {entry.number}
                </p>
                <p className="text-sm font-medium text-zinc-900 leading-relaxed">
                  {lang === "mr" ? entry.labelMr : entry.labelEn}
                </p>
                <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
                  {lang === "mr" ? entry.scopeMr : entry.scopeEn}
                </p>
              </a>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        {HAZARD_ORDER.map((haz) => {
          const guide = guides[haz];
          return (
            <Card key={haz}>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base leading-relaxed">
                  <ShieldCheck className="h-4 w-4 text-zinc-700" aria-hidden="true" />
                  <span>{HAZARD_LABELS_I18N[lang][haz]}</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="space-y-1">
                  <p className="font-semibold text-green-800">
                    {lang === "mr" ? "काय करावे (Do):" : "Do:"}
                  </p>
                  <ul className="list-disc pl-4 space-y-1 text-zinc-700 leading-relaxed">
                    {guide.doList.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
                <div className="space-y-1 pt-1 border-t border-zinc-100">
                  <p className="font-semibold text-red-700">
                    {lang === "mr" ? "काय टाळावे (Avoid):" : "Avoid:"}
                  </p>
                  <ul className="list-disc pl-4 space-y-1 text-zinc-700 leading-relaxed">
                    {guide.avoidList.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </PublicShell>
  );
}
