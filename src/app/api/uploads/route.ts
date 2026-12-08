import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { hitRateLimit, rateLimitResponse } from "@/lib/ratelimit";
import { SUPABASE_UPLOAD_BUCKET, isSupabaseConfigured } from "@/lib/supabase/config";
import { createRouteClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const MIME_TYPES: Record<string, { extension: string; mediaType: "image" | "video" }> = {
  "image/jpeg": { extension: "jpg", mediaType: "image" },
  "image/png": { extension: "png", mediaType: "image" },
  "image/webp": { extension: "webp", mediaType: "image" },
  "image/gif": { extension: "gif", mediaType: "image" },
  "video/mp4": { extension: "mp4", mediaType: "video" },
  "video/webm": { extension: "webm", mediaType: "video" },
  "video/quicktime": { extension: "mov", mediaType: "video" },
};

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 45 * 1024 * 1024;

/**
 * Member media upload endpoint.
 *
 * With Supabase configured, files go to the public `uploads` Storage bucket in a
 * per-identity folder (`<auth uid>/<member id>-<timestamp>-<uuid>.<ext>`), which
 * the bucket's RLS policies restrict to the owner. Without Supabase (local-only
 * development) files fall back to UPLOAD_DIR / public/uploads.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await requireUser(request);
    if (auth instanceof NextResponse) return auth;

    const limit = hitRateLimit(`upload:${auth.id}`, 20, 60 * 60 * 1000);
    if (!limit.allowed) return rateLimitResponse(limit);

    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ success: false, error: "Choose an image or video file to upload." }, { status: 400 });
    }

    const details = MIME_TYPES[file.type];
    if (!details) {
      return NextResponse.json(
        { success: false, error: "Supported uploads: JPG, PNG, WebP, GIF, MP4, WebM, and MOV." },
        { status: 415 }
      );
    }
    if (file.size === 0 || file.size > (details.mediaType === "image" ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES)) {
      const limitLabel = details.mediaType === "image" ? "10 MB" : "45 MB";
      return NextResponse.json({ success: false, error: `This ${details.mediaType} must be smaller than ${limitLabel}.` }, { status: 413 });
    }

    const fileName = `${auth.id}-${Date.now()}-${randomUUID()}.${details.extension}`;

    if (isSupabaseConfigured && auth.authUserId) {
      const { supabase } = createRouteClient(request);
      const objectPath = `${auth.authUserId}/${fileName}`;
      const { error } = await supabase.storage
        .from(SUPABASE_UPLOAD_BUCKET)
        .upload(objectPath, Buffer.from(await file.arrayBuffer()), {
          contentType: file.type,
          cacheControl: "31536000",
          upsert: false,
        });

      if (error) {
        console.error("Supabase storage upload error:", error);
        return NextResponse.json(
          { success: false, error: `Storage upload failed: ${error.message}` },
          { status: 502 }
        );
      }

      const { data } = supabase.storage.from(SUPABASE_UPLOAD_BUCKET).getPublicUrl(objectPath);
      return NextResponse.json({
        success: true,
        url: data.publicUrl,
        storage: "supabase",
        mediaType: details.mediaType,
        name: file.name,
        size: file.size,
      });
    }

    // Local development fallback.
    const directory = process.env.UPLOAD_DIR || path.join(process.cwd(), "public", "uploads");
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, fileName), Buffer.from(await file.arrayBuffer()));

    return NextResponse.json({
      success: true,
      url: `/uploads/${fileName}`,
      storage: "local",
      mediaType: details.mediaType,
      name: file.name,
      size: file.size,
    });
  } catch (error: any) {
    console.error("Upload error:", error);
    return NextResponse.json({ success: false, error: error?.message || String(error) }, { status: 500 });
  }
}
