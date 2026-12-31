import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/auth";
import { provider, signedUploadUrl } from "@/lib/storage";

// The admin's browser asks here before a direct upload. With R2 it gets a 15-minute signed PUT link;
// with Vercel Blob it's told to use Blob's own client upload (/api/admin/blob-upload).
const KEY = /^resources\/[\w-]+\.(pdf|png|jpe?g|webp|docx|txt|md)$/;

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!can(user?.role, "content")) return Response.json({ error: "Content editors only" }, { status: 403 });
  const { key } = (await request.json().catch(() => ({}))) as { key?: string };
  if (!key || !KEY.test(key)) return Response.json({ error: "Bad path" }, { status: 400 });
  const p = provider();
  if (p === "r2") return Response.json({ provider: p, url: await signedUploadUrl(key) });
  return Response.json({ provider: p });
}
