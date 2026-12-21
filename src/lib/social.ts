import "server-only";
import { db } from "./db";
import { open, seal } from "./secret-box";
import { readStoredFile, signedDownloadUrl, storedFileSize } from "./storage";
import type { SocialPlatform, SocialPost } from "@/generated/prisma/client";

// Posting reels/videos to YouTube and Instagram (Admin → Social media).
// Nothing here runs on its own: a post goes out only after a staff member with the "social"
// permission approves it (publish now or schedule). Scheduled posts are sent by /api/social/run.

export const SOCIAL_MAX_BYTES = 250 * 1024 * 1024;
export const SOCIAL_KEY_RE = /^social\/[0-9a-f-]{36}\.(mp4|mov)$/;
export const PLATFORM_LABEL: Record<SocialPlatform, string> = { YOUTUBE: "YouTube", INSTAGRAM: "Instagram" };
const base = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---- YouTube ------------------------------------------------------------------------------

export const YT_STATE_COOKIE = "mf_yt_state";
export const youtubeConfigured = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
export const youtubeRedirectUri = () => `${base()}/api/social/youtube/callback`;

export function youtubeAuthUrl(state: string) {
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: youtubeRedirectUri(),
    response_type: "code",
    scope: "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly",
    access_type: "offline", // gives a refresh token, so posting works without signing in again
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

async function googleToken(params: Record<string, string>) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, ...params }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; error?: string; error_description?: string };
  if (!res.ok || !data.access_token) throw new Error(data.error === "invalid_grant" ? "YouTube access was revoked or expired. Connect YouTube again." : `Google token error: ${data.error_description || data.error || res.status}`);
  return data;
}

// Called by the OAuth callback: store the channel and its (encrypted) refresh token.
export async function connectYouTube(code: string, staffId: string) {
  const t = await googleToken({ code, redirect_uri: youtubeRedirectUri(), grant_type: "authorization_code" });
  if (!t.refresh_token) throw new Error("Google didn't return a refresh token. Remove MathFlex's access in your Google account settings, then connect again.");
  const res = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", { headers: { Authorization: `Bearer ${t.access_token}` }, signal: AbortSignal.timeout(15_000) });
  const data = (await res.json()) as { items?: { id: string; snippet?: { title?: string; customUrl?: string } }[]; error?: { message?: string } };
  const ch = data.items?.[0];
  if (!ch) throw new Error(data.error?.message ?? "This Google account has no YouTube channel. Pick the account that owns the MathFlex channel.");
  const row = { externalId: ch.id, name: ch.snippet?.title ?? "YouTube channel", handle: ch.snippet?.customUrl ?? null, tokenEnc: seal(t.refresh_token), connectedById: staffId };
  return db.socialAccount.upsert({ where: { platform: "YOUTUBE" }, create: { platform: "YOUTUBE", ...row }, update: { ...row, connectedAt: new Date() } });
}

async function youtubeAccessToken() {
  const acc = await db.socialAccount.findUnique({ where: { platform: "YOUTUBE" } });
  const refresh = acc?.tokenEnc ? open(acc.tokenEnc) : null;
  if (!refresh) throw new Error("YouTube isn't connected. Press Connect YouTube in Admin → Social media.");
  return (await googleToken({ refresh_token: refresh, grant_type: "refresh_token" })).access_token!;
}

const ytText = (s: string, max: number) => s.replace(/[<>]/g, "").trim().slice(0, max);

async function publishYouTube(post: SocialPost) {
  const token = await youtubeAccessToken();
  const video = await readStoredFile(post.mediaKey);
  const meta = {
    snippet: { title: ytText(post.title || post.caption.split("\n")[0] || "MathFlex", 100), description: ytText(post.caption, 5000), categoryId: "27", defaultLanguage: "en" },
    status: { privacyStatus: ["public", "unlisted", "private"].includes(post.privacy) ? post.privacy : "public", selfDeclaredMadeForKids: false },
  };
  const start = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": post.mediaType, "X-Upload-Content-Length": String(video.length) },
    body: JSON.stringify(meta),
    signal: AbortSignal.timeout(30_000),
  });
  const uploadUrl = start.headers.get("location");
  if (!start.ok || !uploadUrl) throw new Error(`YouTube upload couldn't start (${start.status}): ${(await start.text()).slice(0, 300)}`);
  const put = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": post.mediaType }, body: new Uint8Array(video), signal: AbortSignal.timeout(240_000) });
  const v = (await put.json().catch(() => ({}))) as { id?: string; status?: { privacyStatus?: string }; error?: { message?: string } };
  if (!put.ok || !v.id) throw new Error(`YouTube upload failed (${put.status}): ${v.error?.message ?? "no video id"}`);
  // Videos from API projects that Google hasn't audited yet are locked to private.
  const keptPrivate = meta.status.privacyStatus !== "private" && v.status?.privacyStatus === "private";
  return { externalId: v.id, externalUrl: `https://youtu.be/${v.id}`, note: keptPrivate ? "YouTube kept this video private (the API project isn't audited yet). Make it public in YouTube Studio." : null };
}

// ---- Instagram ----------------------------------------------------------------------------

const GRAPH = `https://graph.facebook.com/${process.env.META_GRAPH_VERSION || "v24.0"}`;
const metaToken = () => process.env.META_SOCIAL_TOKEN || process.env.META_PAGE_TOKEN || "";
export const instagramConfigured = () => !!metaToken();

async function graph<T>(path: string, init?: { method?: "GET" | "POST"; params?: Record<string, string> }): Promise<T> {
  const params = new URLSearchParams({ ...init?.params, access_token: metaToken() });
  const post = init?.method === "POST";
  const res = await fetch(`${GRAPH}${path}${post ? "" : `${path.includes("?") ? "&" : "?"}${params}`}`, {
    method: init?.method ?? "GET",
    ...(post ? { headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: params } : {}),
    signal: AbortSignal.timeout(30_000),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok || data.error) throw new Error(`Instagram: ${data.error?.message ?? `HTTP ${res.status}`}`);
  return data;
}

// Finds the Instagram business account linked to the token's Facebook Page(s). Prefers @mathflex.in.
export async function connectInstagram(staffId: string) {
  if (!instagramConfigured()) throw new Error("META_PAGE_TOKEN (or META_SOCIAL_TOKEN) isn't set in Vercel.");
  const r = await graph<{ data: { id: string; name: string; instagram_business_account?: { id: string; username?: string; name?: string } }[] }>(
    "/me/accounts?fields=id,name,instagram_business_account{id,username,name}",
  );
  const found = r.data.map((p) => p.instagram_business_account).filter((a): a is NonNullable<typeof a> => !!a);
  const ig = found.find((a) => a.username === "mathflex.in") ?? found[0];
  if (!ig) throw new Error("No Instagram professional account is linked to the Facebook Page(s) this token manages. Switch @mathflex.in to a Business/Creator account and link it to the Page.");
  const row = { externalId: ig.id, name: ig.name ?? ig.username ?? "Instagram", handle: ig.username ? `@${ig.username}` : null, tokenEnc: null, connectedById: staffId };
  return db.socialAccount.upsert({ where: { platform: "INSTAGRAM" }, create: { platform: "INSTAGRAM", ...row }, update: { ...row, connectedAt: new Date() } });
}

async function instagramAccountId() {
  const acc = await db.socialAccount.findUnique({ where: { platform: "INSTAGRAM" } });
  if (!acc) throw new Error("Instagram isn't connected. Press Check Instagram in Admin → Social media.");
  return acc.externalId;
}

const igCaption = (s: string) => s.trim().slice(0, 2200);

// Step 1: hand Instagram a link to the video. Instagram downloads and processes it.
async function startInstagram(post: SocialPost) {
  const igId = await instagramAccountId();
  const videoUrl = await signedDownloadUrl(post.mediaKey, 3600);
  if (!videoUrl) throw new Error("Instagram needs the video in cloud storage (Vercel Blob), which only exists on the live site.");
  const c = await graph<{ id: string }>(`/${igId}/media`, { method: "POST", params: { media_type: "REELS", video_url: videoUrl, caption: igCaption(post.caption), share_to_feed: "true" } });
  return c.id;
}

// Step 2: once processing is done, publish. Returns null while Instagram is still processing.
async function finishInstagram(containerId: string) {
  const s = await graph<{ status_code?: string; status?: string }>(`/${containerId}?fields=status_code,status`);
  if (s.status_code === "IN_PROGRESS") return null;
  if (s.status_code !== "FINISHED") throw new Error(`Instagram couldn't process the video (${s.status_code ?? "unknown"}${s.status ? `: ${s.status}` : ""}). Check it's an MP4/MOV reel, 3–90 seconds, 9:16.`);
  const igId = await instagramAccountId();
  const m = await graph<{ id: string }>(`/${igId}/media_publish`, { method: "POST", params: { creation_id: containerId } });
  const p = await graph<{ permalink?: string }>(`/${m.id}?fields=permalink`).catch(() => ({ permalink: undefined }));
  return { externalId: m.id, externalUrl: p.permalink ?? null };
}

// ---- Publishing ---------------------------------------------------------------------------

// Sends one approved post. Claims it first so two runs can never post it twice.
export async function publishPost(id: string, deadline = Date.now() + 240_000) {
  const claimed = await db.socialPost.updateMany({
    where: { id, OR: [{ status: "SCHEDULED", OR: [{ scheduledAt: null }, { scheduledAt: { lte: new Date() } }] }, { status: "PUBLISHING", containerId: { not: null } }] },
    data: { status: "PUBLISHING", attempts: { increment: 1 } },
  });
  if (!claimed.count) return db.socialPost.findUnique({ where: { id } });
  const post = (await db.socialPost.findUnique({ where: { id } }))!;
  try {
    if (post.platform === "YOUTUBE") {
      const r = await publishYouTube(post);
      return db.socialPost.update({ where: { id }, data: { status: "PUBLISHED", externalId: r.externalId, externalUrl: r.externalUrl, error: r.note, publishedAt: new Date() } });
    }
    const containerId = post.containerId ?? (await startInstagram(post));
    if (!post.containerId) await db.socialPost.update({ where: { id }, data: { containerId } });
    while (Date.now() < deadline) {
      const done = await finishInstagram(containerId);
      if (done) return db.socialPost.update({ where: { id }, data: { status: "PUBLISHED", externalId: done.externalId, externalUrl: done.externalUrl, error: null, publishedAt: new Date() } });
      await sleep(5_000);
    }
    // Still processing: stays PUBLISHING with its container; the next /api/social/run finishes it.
    return db.socialPost.update({ where: { id }, data: { error: "Instagram is still processing the video. It will be published on the next run." } });
  } catch (e) {
    return db.socialPost.update({ where: { id }, data: { status: "FAILED", error: errText(e), containerId: null } });
  }
}

// Called by /api/social/run (cron): sends posts that are due and finishes Instagram ones in processing.
// A post stuck in PUBLISHING without a container (the function was killed mid-upload) is marked
// FAILED rather than retried, so a video is never uploaded twice by accident.
export async function runDuePosts(budgetMs = 240_000) {
  const deadline = Date.now() + budgetMs;
  await db.socialPost.updateMany({
    where: { status: "PUBLISHING", containerId: null, updatedAt: { lt: new Date(Date.now() - 15 * 60_000) } },
    data: { status: "FAILED", error: "Publishing was interrupted. Check the channel before pressing Retry, in case it went out." },
  });
  const due = await db.socialPost.findMany({
    where: { OR: [{ status: "SCHEDULED", scheduledAt: { lte: new Date() } }, { status: "PUBLISHING", containerId: { not: null } }] },
    orderBy: { scheduledAt: "asc" },
    take: 5,
    select: { id: true },
  });
  const results: { id: string; status: string }[] = [];
  for (const p of due) {
    if (Date.now() > deadline - 30_000) break;
    const r = await publishPost(p.id, Math.min(deadline, Date.now() + 120_000));
    results.push({ id: p.id, status: r?.status ?? "missing" });
  }
  return results;
}

// ---- Creating posts -----------------------------------------------------------------------

export type NewPost = {
  mediaKey: string;
  mediaType: string;
  platforms: SocialPlatform[];
  title: string;
  caption: string;
  privacy: string;
  note?: string;
  source: "admin" | "agent";
  createdById?: string | null;
};

export async function createPosts(p: NewPost) {
  if (!SOCIAL_KEY_RE.test(p.mediaKey)) throw new Error("Bad video file.");
  const size = await storedFileSize(p.mediaKey);
  if (size === null) throw new Error("The video file wasn't found. Upload it again.");
  if (size > SOCIAL_MAX_BYTES) throw new Error("The video is larger than 250 MB.");
  const platforms = [...new Set(p.platforms)];
  if (!platforms.length) throw new Error("Pick YouTube, Instagram or both.");
  if (platforms.includes("YOUTUBE") && !(p.title.trim() || p.caption.trim())) throw new Error("YouTube needs a title.");
  return db.$transaction(
    platforms.map((platform) =>
      db.socialPost.create({
        data: {
          platform,
          status: "DRAFT",
          title: p.title.trim().slice(0, 100),
          caption: p.caption.trim().slice(0, 5000),
          privacy: ["public", "unlisted", "private"].includes(p.privacy) ? p.privacy : "public",
          mediaKey: p.mediaKey,
          mediaType: p.mediaType === "video/quicktime" ? "video/quicktime" : "video/mp4",
          mediaSize: size,
          source: p.source,
          note: (p.note ?? "").slice(0, 1000),
          createdById: p.createdById ?? null,
        },
      }),
    ),
  );
}
