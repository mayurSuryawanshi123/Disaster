"use client";

import * as React from "react";
import { Check, Copy, ExternalLink, MapPin, Navigation, Send } from "lucide-react";
import { buildSendableLocation, type SendableLocationInput } from "@/lib/location";

export function SendableLocation({
  location,
  variant = "card",
}: {
  location: SendableLocationInput;
  variant?: "card" | "compact";
}) {
  const [copied, setCopied] = React.useState(false);
  const built = React.useMemo(() => buildSendableLocation(location), [location]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(built.shareText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  }

  async function handleShare() {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: location.title || "DisasterOps Incident Location",
          text: built.shareText,
          url: built.mapsUrl,
        });
        return;
      } catch {
        // Fallback to WhatsApp share below if user cancels or unsupported
      }
    }
    window.open(built.whatsappUrl, "_blank", "noopener,noreferrer");
  }

  if (variant === "compact") {
    return (
      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        <a
          href={built.mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          title={
            built.coordsLabel
              ? `Open in Google Maps (${built.coordsLabel})`
              : `Search ${built.areaLabel} on Google Maps`
          }
          className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900"
        >
          <MapPin className="h-3 w-3 text-blue-600" aria-hidden="true" />
          Map
        </a>
        <button
          type="button"
          onClick={() => void handleCopy()}
          title="Copy location & Google Maps link"
          className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-green-600" aria-hidden="true" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" aria-hidden="true" />
              Copy
            </>
          )}
        </button>
        <a
          href={built.whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          title="Send location via WhatsApp"
          className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900"
        >
          <Send className="h-3 w-3 text-green-600" aria-hidden="true" />
          Send
        </a>
      </div>
    );
  }

  return (
    <div className="rounded-[8px] border border-zinc-200 bg-zinc-50/70 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-800">
          <MapPin className="h-3.5 w-3.5 text-blue-600 flex-shrink-0" aria-hidden="true" />
          <span>{built.areaLabel}</span>
        </div>
        <span
          className={`inline-flex items-center rounded-[4px] border px-1.5 py-0.5 text-[10px] font-medium ${
            built.isExactGps
              ? "border-green-200 bg-green-50 text-green-700"
              : "border-zinc-200 bg-white text-zinc-600"
          }`}
        >
          {built.isExactGps
            ? "Exact GPS Pin"
            : built.coordsLabel
              ? "Taluka Center Fallback"
              : "Area Search"}
        </span>
      </div>

      {built.coordsLabel && (
        <div className="rounded bg-white border border-zinc-200 px-2.5 py-1.5 text-xs font-mono text-zinc-800 flex items-center justify-between gap-2">
          <span className="truncate">{built.coordsLabel}</span>
          <a
            href={built.mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[11px] font-sans font-medium text-blue-700 hover:underline inline-flex items-center gap-1 flex-shrink-0"
          >
            Pin
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <a
          href={built.directionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-8 items-center gap-1.5 rounded-[6px] bg-zinc-900 px-2.5 text-xs font-medium text-white hover:bg-zinc-800"
        >
          <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
          Navigate
        </a>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-green-600" aria-hidden="true" />
              Copied link
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Copy location
            </>
          )}
        </button>
        <button
          type="button"
          onClick={() => void handleShare()}
          className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-green-200 bg-green-50 px-2.5 text-xs font-medium text-green-800 hover:bg-green-100"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          Send location
        </button>
        <a
          href={built.smsUrl}
          className="inline-flex h-8 items-center rounded-[6px] border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100"
        >
          SMS
        </a>
      </div>
    </div>
  );
}
