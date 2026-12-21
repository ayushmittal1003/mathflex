import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { can } from "@/lib/permissions";
import { readStoredFile, signedDownloadUrl } from "@/lib/storage";

// Staff-only preview of a post's video in Admin → Social media.
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!can(user?.role, "social")) return new Response("Not found", { status: 404 });
  const { id } = await ctx.params;
  const post = await db.socialPost.findUnique({ where: { id }, select: { mediaKey: true, mediaType: true } });
  if (!post) return new Response("Not found", { status: 404 });
  const signed = await signedDownloadUrl(post.mediaKey, 900);
  if (signed) return NextResponse.redirect(signed, 302);
  const file = await readStoredFile(post.mediaKey).catch(() => null);
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(file), { headers: { "Content-Type": post.mediaType, "Cache-Control": "private, no-store" } });
}
