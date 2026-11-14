import { db } from "@/lib/db";
import { isStaff } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/auth";
import { hasChapterAccess } from "@/lib/access";
import { readStoredFile, signedDownloadUrl } from "@/lib/storage";

const TYPES: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };

const RESIZE_WIDTHS = new Set([128, 256, 384, 640, 828, 1080, 1200, 1920]);
// Uploaded images never change (each upload gets a new name), so browsers and Vercel's CDN keep them.
const PUBLIC_CACHE = { "Cache-Control": "public, max-age=31536000, immutable", "CDN-Cache-Control": "public, max-age=31536000, immutable" };

// Serves uploaded files. Posters/banner images are public; notes & mind maps
// require the student to own the chapter (unless marked free in admin).
export async function GET(req: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const key = (await params).key.join("/");
  const url = `/api/files/${key}`;
  const isResource = key.startsWith("resources/");

  if (isResource) {
    const resource = await db.resource.findFirst({ where: { fileUrl: url } });
    if (!resource) return new Response("Not found", { status: 404 });
    const user = await getCurrentUser();
    const isAdmin = isStaff(user?.role);
    const owns = !!resource.chapterId && (await hasChapterAccess(user?.id, resource.chapterId));
    if (!isAdmin && (!resource.isPublished || (resource.requiresPurchase && !owns))) {
      return new Response("Buy the chapter to open these notes.", { status: 403 });
    }
    // On Vercel: hand out a 10-minute signed link instead of streaming large PDFs.
    try {
      const signed = await signedDownloadUrl(key);
      if (signed) return Response.redirect(signed, 302);
    } catch (e) {
      console.error("signed URL failed, streaming instead", e);
    }
  } else if (!key.startsWith("images/")) {
    return new Response("Not found", { status: 404 });
  }

  try {
    const data = await readStoredFile(key);
    const ext = key.split(".").pop()?.toLowerCase() ?? "";
    // ?w= : a resized WebP copy of a public image (thumbnails are uploaded at ~2 MB). Vercel's CDN
    // keeps each size, so the resize runs once per image and width.
    const w = Number(new URL(req.url).searchParams.get("w"));
    if (!isResource && RESIZE_WIDTHS.has(w) && ext !== "gif") {
      try {
        const sharp = (await import("sharp")).default;
        const out = await sharp(data).rotate().resize({ width: w, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
        return new Response(new Uint8Array(out), { headers: { "Content-Type": "image/webp", ...PUBLIC_CACHE } });
      } catch (e) {
        console.error("[files] resize failed, sending the original", (e as Error).message);
      }
    }
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": TYPES[ext] ?? "application/octet-stream",
        ...(isResource ? { "Cache-Control": "private, max-age=600" } : PUBLIC_CACHE),
        "Content-Disposition": "inline",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
