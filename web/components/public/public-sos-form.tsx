"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, Compass, Loader2, PhoneCall } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SOS_TYPE_LABELS_I18N, type AlertLang } from "@/lib/i18n-alerts";
import type { PublicDistrictRow, PublicTalukaRow } from "@/lib/public-data";
import { GUEST_SOS_TYPES, type GuestSosType } from "@/lib/validation";

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          callback: (token: string) => void;
          "expired-callback"?: () => void;
        }
      ) => string;
      reset?: (widgetId: string) => void;
    };
  }
}

interface PublicSosFormProps {
  lang: AlertLang;
  districts: PublicDistrictRow[];
  talukas: PublicTalukaRow[];
  turnstileSiteKey: string;
}

export function PublicSosForm({
  lang,
  districts,
  talukas,
  turnstileSiteKey,
}: PublicSosFormProps) {
  const [sosType, setSosType] = React.useState<GuestSosType>("flood");
  const [districtId, setDistrictId] = React.useState<string>("");
  const [talukaId, setTalukaId] = React.useState<string>("");
  const [lat, setLat] = React.useState<number | null>(null);
  const [lon, setLon] = React.useState<number | null>(null);
  const [geoStatus, setGeoStatus] = React.useState<string | null>(null);
  const [description, setDescription] = React.useState("");
  const [contactPhone, setContactPhone] = React.useState("");
  const [honeypot, setHoneypot] = React.useState("");
  const [turnstileToken, setTurnstileToken] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [submittedMsg, setSubmittedMsg] = React.useState<string | null>(null);

  const turnstileRef = React.useRef<HTMLDivElement | null>(null);
  const widgetIdRef = React.useRef<string | null>(null);

  const filteredTalukas = React.useMemo(() => {
    if (!districtId) return talukas;
    return talukas.filter((t) => t.district_id === districtId);
  }, [talukas, districtId]);

  React.useEffect(() => {
    if (!turnstileSiteKey || !turnstileRef.current) return;

    const renderWidget = () => {
      if (!turnstileRef.current || !window.turnstile || widgetIdRef.current) return;
      widgetIdRef.current = window.turnstile.render(turnstileRef.current, {
        sitekey: turnstileSiteKey,
        callback: (token: string) => setTurnstileToken(token),
        "expired-callback": () => setTurnstileToken(""),
      });
    };

    if (window.turnstile) {
      renderWidget();
      return;
    }

    const scriptId = "cf-turnstile-script";
    if (!document.getElementById(scriptId)) {
      const script = document.createElement("script");
      script.id = scriptId;
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      script.onload = renderWidget;
      document.head.appendChild(script);
    }
  }, [turnstileSiteKey]);

  function handleUseMyLocation() {
    if (!navigator.geolocation) {
      setGeoStatus(
        lang === "mr"
          ? "ब्राउझरमध्ये स्थान सेवा उपलब्ध नाही. कृपया तालुका निवडा."
          : "Geolocation unavailable in this browser. Please select a taluka."
      );
      return;
    }

    setGeoStatus(lang === "mr" ? "तुमचे स्थान शोधत आहे..." : "Getting your location...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(5));
        const nextLon = Number(pos.coords.longitude.toFixed(5));
        setLat(nextLat);
        setLon(nextLon);
        setGeoStatus(
          lang === "mr"
            ? `स्थान नोंदवले (${nextLat}, ${nextLon}).`
            : `Location attached (${nextLat}, ${nextLon}).`
        );
      },
      () => {
        setGeoStatus(
          lang === "mr"
            ? "स्थान परवानगी नाकारली. कृपया तालुका निवडा."
            : "Location permission denied. Please choose your taluka below."
        );
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSubmittedMsg(null);

    if (!talukaId && (lat === null || lon === null)) {
      setErrorMsg(
        lang === "mr"
          ? "कृपया तालुका निवडा किंवा 'माझे स्थान वापरा' वर क्लिक करा."
          : "Please select a taluka or attach your GPS location."
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/public/sos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: sosType,
          description,
          taluka_id: talukaId || undefined,
          lat,
          lon,
          contact_phone: contactPhone.trim() || undefined,
          honeypot,
          turnstile_token: turnstileToken || undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(
          data.error ||
            (lang === "mr"
              ? "तक्रार नोंदवता आली नाही. कृपया त्वरित ११२ वर कॉल करा."
              : "Could not submit your SOS report. Please call 112 immediately.")
        );
        if (widgetIdRef.current && window.turnstile?.reset) {
          window.turnstile.reset(widgetIdRef.current);
          setTurnstileToken("");
        }
        return;
      }

      setSubmittedMsg(
        lang === "mr"
          ? "नोंद प्राप्त झाली. ही मदतीची खात्री नाही. तात्काळ जीवितास धोका असल्यास ११२ वर कॉल करा."
          : data.message ||
              "Received. This is not a guarantee of response. For immediate danger call 112."
      );
      setDescription("");
      setContactPhone("");
      setLat(null);
      setLon(null);
      setGeoStatus(null);
    } catch {
      setErrorMsg(
        lang === "mr"
          ? "नेटवर्क त्रुटी. तात्काळ मदतीसाठी कृपया ११२ वर कॉल करा."
          : "Network error submitting SOS. For immediate danger, call 112."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Top 112 warning banner */}
      <div className="rounded-[8px] border border-red-300 bg-red-50 p-4 text-sm text-red-950 flex items-start gap-3">
        <PhoneCall className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-semibold">
            {lang === "mr"
              ? "तात्काळ जीवघेण्या संकटात: आधी ११२ वर कॉल करा!"
              : "Immediate life-threatening danger: Call 112 first!"}
          </p>
          <p className="text-xs text-red-900 leading-relaxed">
            {lang === "mr"
              ? "हा फॉर्म नोंदवणे म्हणजे तात्काळ बचाव पथक पोहोचण्याची खात्री नाही. हे पोर्टल २४x७ नियंत्रण कक्ष नाही."
              : "Submitting this form does not guarantee immediate rescue dispatch. This portal is not a 24x7 live dispatch center."}
          </p>
        </div>
      </div>

      {submittedMsg && (
        <div
          role="status"
          className="rounded-[8px] border border-green-300 bg-green-50 p-4 text-sm text-green-950 flex items-start gap-2.5"
        >
          <CheckCircle2 className="h-5 w-5 text-green-700 flex-shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-medium">{submittedMsg}</p>
            <p className="text-xs text-green-800 mt-1">
              {lang === "mr"
                ? "अधिकृत प्रतिसाद पथक पडताळणीनंतर उपलब्धतेनुसार पुढील कार्यवाही करेल."
                : "Duty officers review unverified SOS reports alongside official helplines."}
            </p>
          </div>
        </div>
      )}

      <Card className="border-zinc-200 bg-white">
        <CardHeader>
          <CardTitle className="text-base font-semibold text-zinc-900">
            {lang === "mr" ? "आपत्कालीन मदत नोंदणी (SOS)" : "Emergency Help Report (Guest SOS)"}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Hidden honeypot field */}
            <div className="sr-only" aria-hidden="true">
              <label htmlFor="sos-company-field">Leave blank</label>
              <input
                id="sos-company-field"
                name="honeypot"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
              />
            </div>

            <div>
              <label
                htmlFor="sos-type"
                className="block text-xs font-medium text-zinc-700 mb-1"
              >
                {lang === "mr" ? "आपत्तीचा प्रकार *" : "Emergency type *"}
              </label>
              <select
                id="sos-type"
                value={sosType}
                onChange={(e) => setSosType(e.target.value as GuestSosType)}
                className="h-10 w-full rounded-[6px] border border-zinc-200 bg-white px-3 text-sm text-zinc-900"
              >
                {GUEST_SOS_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {SOS_TYPE_LABELS_I18N[lang][t] || t}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="sos-district"
                  className="block text-xs font-medium text-zinc-700 mb-1"
                >
                  {lang === "mr" ? "जिल्हा (पर्यायी फिल्टर)" : "District (optional filter)"}
                </label>
                <select
                  id="sos-district"
                  value={districtId}
                  onChange={(e) => {
                    setDistrictId(e.target.value);
                    setTalukaId("");
                  }}
                  className="h-10 w-full rounded-[6px] border border-zinc-200 bg-white px-3 text-sm text-zinc-900"
                >
                  <option value="">
                    {lang === "mr" ? "सर्व जिल्हे" : "All districts"}
                  </option>
                  {districts.map((d) => (
                    <option key={d.id} value={d.id}>
                      {lang === "mr" ? d.name_mr || d.name : d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="sos-taluka"
                  className="block text-xs font-medium text-zinc-700 mb-1"
                >
                  {lang === "mr" ? "तालुका *" : "Taluka *"}
                </label>
                <select
                  id="sos-taluka"
                  value={talukaId}
                  onChange={(e) => setTalukaId(e.target.value)}
                  className="h-10 w-full rounded-[6px] border border-zinc-200 bg-white px-3 text-sm text-zinc-900"
                >
                  <option value="">
                    {lang === "mr" ? "तालुका निवडा..." : "Select taluka..."}
                  </option>
                  {filteredTalukas.map((t) => (
                    <option key={t.id} value={t.id}>
                      {lang === "mr" ? t.name_mr || t.name : t.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <button
                type="button"
                onClick={handleUseMyLocation}
                className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-zinc-200 bg-zinc-50 px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-100"
              >
                <Compass className="h-4 w-4" aria-hidden="true" />
                {lang === "mr"
                  ? "माझे GPS स्थान जोडा (पर्यायी)"
                  : "Use my location (optional)"}
              </button>
              {geoStatus && <p className="text-xs text-zinc-600">{geoStatus}</p>}
            </div>

            <div>
              <label
                htmlFor="sos-description"
                className="block text-xs font-medium text-zinc-700 mb-1"
              >
                {lang === "mr"
                  ? "थोडक्यात परिस्थिती व पत्ता (कमाल ३०० अक्षरे, लिंक टाळा) *"
                  : "Short description & landmark (max 300 chars, no links) *"}
              </label>
              <textarea
                id="sos-description"
                required
                minLength={5}
                maxLength={300}
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={
                  lang === "mr"
                    ? "उदा. मुळशी गावाजवळ पुलावर पाणी भरले आहे, ४ जण अडकले आहेत."
                    : "e.g. Water rising near bridge in Mulshi village, 4 people stranded."
                }
                className="w-full rounded-[6px] border border-zinc-200 bg-white p-3 text-sm text-zinc-900 placeholder:text-zinc-400"
              />
              <p className="mt-1 text-[11px] text-zinc-500 tabular-nums">
                {description.length} / 300
              </p>
            </div>

            <div>
              <label
                htmlFor="sos-phone"
                className="block text-xs font-medium text-zinc-700 mb-1"
              >
                {lang === "mr"
                  ? "संपर्क मोबाइल क्रमांक (पर्यायी, फक्त अधिकाऱ्यांना दिसेल)"
                  : "Optional contact phone (10 digits, visible only to duty authorities)"}
              </label>
              <input
                id="sos-phone"
                type="tel"
                inputMode="numeric"
                maxLength={14}
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="9876543210"
                className="h-10 w-full rounded-[6px] border border-zinc-200 bg-white px-3 text-sm text-zinc-900 placeholder:text-zinc-400"
              />
            </div>

            {turnstileSiteKey && (
              <div className="pt-1">
                <div ref={turnstileRef} />
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="rounded-[6px] border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800 flex items-start gap-2"
              >
                <AlertTriangle className="h-4 w-4 text-red-600 flex-shrink-0 mt-0.5" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-10 w-full sm:w-auto items-center justify-center gap-2 rounded-[6px] bg-red-600 px-5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {lang === "mr" ? "SOS मदत विनंती पाठवा" : "Submit SOS Report"}
            </button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
