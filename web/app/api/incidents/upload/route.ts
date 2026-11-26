import { NextResponse } from "next/server";
import crypto from "crypto";
import { getVerifiedUserContext } from "@/lib/auth-server";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_PHOTO_BYTES,
} from "@/lib/incidents";

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

/**
 * Verify magic bytes so spoofed non-image files (e.g. .exe or .html renamed to .png)
 * are strictly rejected even if Content-Type claims to be an image.
 */
function hasValidImageMagicBytes(buf: Uint8Array, mime: string): boolean {
  if (buf.length < 12) return false;

  if (mime === "image/jpeg") {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === "image/png") {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    );
  }
  if (mime === "image/gif") {
    return (
      buf[0] === 0x47 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x38
    );
  }
  if (mime === "image/webp") {
    return (
      buf[0] === 0x52 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x46 &&
      buf[8] === 0x57 &&
      buf[9] === 0x45 &&
      buf[10] === 0x42 &&
      buf[11] === 0x50
    );
  }
  return false;
}

export async function POST(request: Request) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Expected multipart form data." },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  if (!file || !(file instanceof File)) {
    return NextResponse.json({ error: "No image file provided." }, { status: 400 });
  }

  if (file.size === 0) {
    return NextResponse.json({ error: "Uploaded file is empty." }, { status: 400 });
  }

  if (file.size > MAX_PHOTO_BYTES) {
    return NextResponse.json(
      { error: "Photo must be 5 MB or smaller." },
      { status: 400 }
    );
  }

  if (
    !(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(file.type)
  ) {
    return NextResponse.json(
      { error: "Only image files (JPEG, PNG, WebP, GIF) are allowed." },
      { status: 400 }
    );
  }

  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);

  if (!hasValidImageMagicBytes(bytes, file.type)) {
    return NextResponse.json(
      { error: "File content is not a valid supported image." },
      { status: 400 }
    );
  }

  const ext = MIME_TO_EXT[file.type] || "jpg";
  const storagePath = `${ctx.userId}/${crypto.randomUUID()}.${ext}`;

  const { error: uploadError } = await ctx.supabase.storage
    .from("incident-photos")
    .upload(storagePath, bytes, {
      contentType: file.type,
      upsert: false,
    });

  if (uploadError) {
    return NextResponse.json(
      {
        error: `Photo upload failed: ${uploadError.message}. Ensure the 'incident-photos' bucket exists in Supabase Storage.`,
      },
      { status: 500 }
    );
  }

  const {
    data: { publicUrl },
  } = ctx.supabase.storage.from("incident-photos").getPublicUrl(storagePath);

  return NextResponse.json({ url: publicUrl }, { status: 201 });
}
