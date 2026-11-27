import type { Metadata } from "next";
import { PublicSosForm } from "@/components/public/public-sos-form";
import { PublicShell, parsePublicLang } from "@/components/public/public-shell";
import { fetchPublicDistrictsAndTalukas } from "@/lib/public-data";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Report Emergency (Guest SOS) — DisasterOps Public Portal",
  description:
    "Submit a no-login emergency report in Pune Division. For life-threatening emergencies call 112 immediately.",
};

export default async function PublicSosPage({
  searchParams,
}: {
  searchParams: { lang?: string };
}) {
  const lang = parsePublicLang(searchParams.lang);
  const geoRes = await fetchPublicDistrictsAndTalukas();

  const siteKey = (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "").trim();
  const secretKey = (process.env.TURNSTILE_SECRET_KEY || "").trim();
  const activeSiteKey = siteKey && secretKey ? siteKey : "";

  return (
    <PublicShell lang={lang} currentPath="/public/sos">
      <div className="space-y-1">
        <h1 className="text-[20px] font-semibold tracking-tight text-zinc-900">
          {lang === "mr"
            ? "आपत्कालीन मदत नोंदणी (लॉगिनशिवाय)"
            : "Guest Emergency Report (SOS)"}
        </h1>
        <p className="text-sm text-zinc-600 leading-relaxed">
          {lang === "mr"
            ? "लॉगिनशिवाय तात्काळ घटनेची माहिती संबंधित प्राधिकरण अधिकाऱ्यांपर्यंत पोहोचवा."
            : "Report an urgent situation to duty authorities without registering an account."}
        </p>
      </div>

      <PublicSosForm
        lang={lang}
        districts={geoRes.data.districts}
        talukas={geoRes.data.talukas}
        turnstileSiteKey={activeSiteKey}
      />
    </PublicShell>
  );
}
