"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Upload, X, MapPin, ExternalLink } from "lucide-react";
import { parseCoordsFromInput, buildSendableLocation } from "@/lib/location";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/shared/state-views";
import {
  DISASTER_TYPES,
  DISASTER_TYPE_LABELS,
  SEVERITY_LEVELS,
  SEVERITY_LABELS,
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_PHOTO_BYTES,
  createIncidentSchema,
  DisasterType,
  SeverityLevel,
} from "@/lib/incidents";

interface DistrictOption {
  id: string;
  name: string;
}

interface TalukaOption {
  id: string;
  name: string;
  district_id: string;
  is_ghat: boolean;
}

interface IncidentReportFormProps {
  districts: DistrictOption[];
  talukas: TalukaOption[];
}

export function IncidentReportForm({ districts, talukas }: IncidentReportFormProps) {
  const router = useRouter();
  const [talukaId, setTalukaId] = React.useState("");
  const [type, setType] = React.useState<DisasterType>("flood");
  const [severity, setSeverity] = React.useState<SeverityLevel>("moderate");
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [lat, setLat] = React.useState("");
  const [lon, setLon] = React.useState("");
  const [locationPaste, setLocationPaste] = React.useState("");
  const [photoFile, setPhotoFile] = React.useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);
  const [dragOver, setDragOver] = React.useState(false);
  const [locating, setLocating] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (!photoFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(photoFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photoFile]);

  const selectClass =
    "flex h-10 w-full rounded-[8px] border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 transition-[color,background-color,border-color] duration-120 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:cursor-not-allowed disabled:opacity-50";

  const handleUseLocation = () => {
    setError(null);
    if (!navigator.geolocation) {
      setError("Browser geolocation is not supported. Enter coordinates manually.");
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLat(position.coords.latitude.toFixed(6));
        setLon(position.coords.longitude.toFixed(6));
        setLocating(false);
      },
      (geoErr) => {
        setError(`Location unavailable (${geoErr.message}). Enter coordinates manually.`);
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const validateAndSetFile = (file: File | null) => {
    setError(null);
    if (!file) {
      setPhotoFile(null);
      return;
    }

    if (!(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(file.type)) {
      setError("Only image files (JPEG, PNG, WebP, GIF) are allowed.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      setPhotoFile(null);
      return;
    }

    if (file.size > MAX_PHOTO_BYTES) {
      setError("Photo must be 5 MB or smaller.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      setPhotoFile(null);
      return;
    }

    setPhotoFile(file);
  };

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    validateAndSetFile(e.target.files?.[0] || null);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    if (submitting) return;
    validateAndSetFile(e.dataTransfer.files?.[0] || null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedLat = lat.trim() ? Number(lat.trim()) : null;
    const parsedLon = lon.trim() ? Number(lon.trim()) : null;

    if ((lat.trim() && Number.isNaN(parsedLat)) || (lon.trim() && Number.isNaN(parsedLon))) {
      setError("Latitude and longitude must be valid numbers.");
      return;
    }

    const validation = createIncidentSchema.safeParse({
      taluka_id: talukaId,
      type,
      severity,
      title,
      description,
      lat: parsedLat,
      lon: parsedLon,
      photo_url: null,
    });

    if (!validation.success) {
      setError(validation.error.issues[0]?.message || "Please check all form fields.");
      return;
    }

    setSubmitting(true);

    try {
      let photoUrl: string | null = null;

      if (photoFile) {
        const formData = new FormData();
        formData.append("file", photoFile);

        const uploadRes = await fetch("/api/incidents/upload", {
          method: "POST",
          body: formData,
        });
        const uploadData = await uploadRes.json();

        if (!uploadRes.ok) {
          setError(uploadData.error || "Failed to upload photo.");
          setSubmitting(false);
          return;
        }
        photoUrl = uploadData.url;
      }

      const res = await fetch("/api/incidents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...validation.data,
          photo_url: photoUrl,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to submit incident.");
        setSubmitting(false);
        return;
      }

      router.push(`/dashboard/incidents/${data.incident.id}`);
      router.refresh();
    } catch {
      setError("Network error while submitting incident.");
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error && <ErrorState message={error} />}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Left Column: Classification & Description */}
        <Card>
          <CardHeader>
            <CardTitle>Classification &amp; Details</CardTitle>
            <CardDescription>
              Identify the hazard category, severity, taluka, and field observations.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-3">
              <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider">
                Hazard &amp; Area
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="type">Disaster Type</Label>
                  <select
                    id="type"
                    value={type}
                    onChange={(e) => setType(e.target.value as DisasterType)}
                    disabled={submitting}
                    className={selectClass}
                  >
                    {DISASTER_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {DISASTER_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="severity">Severity Level</Label>
                  <select
                    id="severity"
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value as SeverityLevel)}
                    disabled={submitting}
                    className={selectClass}
                  >
                    {SEVERITY_LEVELS.map((s) => (
                      <option key={s} value={s}>
                        {SEVERITY_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="taluka">Taluka (Pune Division)</Label>
                <select
                  id="taluka"
                  required
                  value={talukaId}
                  onChange={(e) => setTalukaId(e.target.value)}
                  disabled={submitting}
                  className={selectClass}
                >
                  <option value="">Select district and taluka...</option>
                  {districts.map((district) => (
                    <optgroup key={district.id} label={district.name}>
                      {talukas
                        .filter((t) => t.district_id === district.id)
                        .map((taluka) => (
                          <option key={taluka.id} value={taluka.id}>
                            {taluka.name}
                            {taluka.is_ghat ? " (Ghat)" : ""}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
              </div>
            </div>

            <div className="pt-3 border-t border-zinc-200 space-y-4">
              <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider">
                Summary
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="title">Title</Label>
                <Input
                  id="title"
                  type="text"
                  placeholder="e.g., Waterlogging on Sinhagad Road near bridge"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  disabled={submitting}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="description">Description</Label>
                <textarea
                  id="description"
                  rows={5}
                  required
                  placeholder="Describe the situation, affected area, stranded people, or road blockages..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={submitting}
                  className="flex w-full rounded-[8px] border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 transition-[color,background-color,border-color] duration-120 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:cursor-not-allowed disabled:opacity-50"
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Right Column: Coordinates & Photo Dropzone */}
        <Card>
          <CardHeader>
            <CardTitle>Location &amp; Photo Evidence</CardTitle>
            <CardDescription>
              Optional GPS coordinates for map pinning and photo evidence up to 5 MB.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-zinc-500 uppercase tracking-wider">
                  GPS Coordinates (Optional)
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleUseLocation}
                  disabled={locating || submitting}
                >
                  <MapPin className="h-3.5 w-3.5 text-zinc-600" strokeWidth={1.75} />
                  <span>{locating ? "Locating..." : "Use my location"}</span>
                </Button>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="location-paste">Paste Google Maps Link or Lat, Lon (Optional)</Label>
                <Input
                  id="location-paste"
                  type="text"
                  placeholder="e.g. https://maps.google.com/?q=18.5204,73.8567 or 18.5204, 73.8567"
                  value={locationPaste}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setLocationPaste(raw);
                    const parsed = parseCoordsFromInput(raw);
                    if (parsed) {
                      setLat(String(parsed.lat));
                      setLon(String(parsed.lon));
                    }
                  }}
                  disabled={submitting}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="lat">Latitude</Label>
                  <Input
                    id="lat"
                    type="text"
                    inputMode="decimal"
                    placeholder="18.5204"
                    value={lat}
                    onChange={(e) => setLat(e.target.value)}
                    disabled={submitting}
                    className="tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lon">Longitude</Label>
                  <Input
                    id="lon"
                    type="text"
                    inputMode="decimal"
                    placeholder="73.8567"
                    value={lon}
                    onChange={(e) => setLon(e.target.value)}
                    disabled={submitting}
                    className="tabular-nums"
                  />
                </div>
              </div>

              {lat.trim() && lon.trim() && !Number.isNaN(Number(lat)) && !Number.isNaN(Number(lon)) && (
                <a
                  href={
                    buildSendableLocation({
                      lat: Number(lat),
                      lon: Number(lon),
                    }).mapsUrl
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  Verify sendable Google Maps pin ({Number(lat).toFixed(5)}, {Number(lon).toFixed(5)})
                </a>
              )}
            </div>

            <div className="pt-3 border-t border-zinc-200 space-y-2">
              <Label htmlFor="photo">Photo Evidence (Optional)</Label>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
                className={`rounded-[8px] border border-dashed p-5 text-center transition-[color,background-color,border-color] duration-120 ease-out ${
                  dragOver
                    ? "border-zinc-900 bg-zinc-50"
                    : "border-zinc-300 bg-zinc-50/50"
                }`}
              >
                <input
                  ref={fileInputRef}
                  id="photo"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={handlePhotoChange}
                  disabled={submitting}
                  className="sr-only"
                />

                {!photoFile ? (
                  <div className="space-y-2">
                    <Upload
                      className="h-5 w-5 text-zinc-400 mx-auto"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <div className="text-sm text-zinc-600">
                      <label
                        htmlFor="photo"
                        className="font-medium text-zinc-900 underline underline-offset-4 cursor-pointer"
                      >
                        Choose an image
                      </label>{" "}
                      or drag and drop here
                    </div>
                    <p className="text-xs text-zinc-500">
                      JPEG, PNG, WebP, or GIF up to 5 MB
                    </p>
                  </div>
                ) : (
                  <div className="flex items-center gap-3 text-left">
                    {previewUrl && (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={previewUrl}
                        alt={`Preview of ${photoFile.name}`}
                        className="h-16 w-16 rounded-[6px] border border-zinc-200 object-cover bg-white flex-shrink-0"
                      />
                    )}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-sm font-medium text-zinc-900 truncate">
                        {photoFile.name}
                      </p>
                      <p className="text-xs text-zinc-500 tabular-nums">
                        {(photoFile.size / 1024 / 1024).toFixed(2)} MB
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Remove selected photo"
                      onClick={() => validateAndSetFile(null)}
                      disabled={submitting}
                    >
                      <X className="h-4 w-4" strokeWidth={1.75} />
                    </Button>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button type="submit" disabled={submitting}>
                {submitting ? "Submitting..." : "Submit Incident Report"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => router.push("/dashboard/incidents")}
                disabled={submitting}
              >
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </form>
  );
}
