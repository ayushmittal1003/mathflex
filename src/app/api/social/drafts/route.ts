import { z } from "zod";
import { agentApiEnabled, isAgentRequest } from "@/lib/agent-auth";
import { db } from "@/lib/db";
import { allow, clientIp } from "@/lib/rate-limit";
import { SOCIAL_KEY_RE, createPosts } from "@/lib/social";

// The marketing / content agents add finished reels here. They always land as DRAFTS in
// Admin → Social media; only a staff member can publish or schedule them.
// 1. Upload the video to /api/admin/blob-upload (path social/<uuid>.mp4, same bearer token).
// 2. POST here with the file key and the copy. GET lists recent posts and their status.
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

const Body = z.object({
  mediaKey: z.string().regex(SOCIAL_KEY_RE),
  mediaType: z.enum(["video/mp4", "video/quicktime"]).default("video/mp4"),
  platforms: z.array(z.enum(["YOUTUBE", "INSTAGRAM"])).min(1),
  title: z.string().max(100).default(""),
  caption: z.string().max(5000).default(""),
  privacy: z.enum(["public", "unlisted", "private"]).default("public"),
  note: z.string().max(1000).default(""), // e.g. suggested post time and why, sources checked
});

async function guard(req: Request) {
  if (!agentApiEnabled()) return json({ error: "Not found" }, 404);
  if (!(await allow(`agent:${await clientIp()}`, 60, 3600))) return json({ error: "Too many requests" }, 429);
  if (!isAgentRequest(req)) return json({ error: "Unauthorized" }, 401);
  return null;
}

export async function POST(req: Request) {
  const blocked = await guard(req);
  if (blocked) return blocked;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") }, 400);
  try {
    const posts = await createPosts({ ...parsed.data, source: "agent" });
    return json({ drafts: posts.map((p) => ({ id: p.id, platform: p.platform, status: p.status })), review: "/admin/social" }, 201);
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
}

export async function GET(req: Request) {
  const blocked = await guard(req);
  if (blocked) return blocked;
  const posts = await db.socialPost.findMany({
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, platform: true, status: true, title: true, source: true, scheduledAt: true, publishedAt: true, externalUrl: true, error: true, createdAt: true },
  });
  return json({ posts });
}
