#!/usr/bin/env node
// Uploads a finished reel and adds it to Admin → Social media as a DRAFT (it is never published
// from here: a staff member approves it in the admin panel).
//
//   node scripts/reels/submit_draft.mjs reel.mp4 post.json [--site https://mathflex.in]
//
// post.json: { "platforms": ["YOUTUBE","INSTAGRAM"], "title": "...", "caption": "...",
//              "privacy": "public", "note": "why / suggested time" }
// Auth: AGENT_API_TOKEN in the environment (in Claude's cloud sessions the network proxy adds it).
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { upload } from "@vercel/blob/client";

const [videoPath, postPath, ...rest] = process.argv.slice(2);
if (!videoPath || !postPath) {
  console.error("usage: submit_draft.mjs <video.mp4|.mov> <post.json> [--site URL]");
  process.exit(1);
}
const site = (rest[rest.indexOf("--site") + 1] && rest.includes("--site") ? rest[rest.indexOf("--site") + 1] : process.env.SITE_URL || "https://mathflex.in").replace(/\/$/, "");
const token = process.env.AGENT_API_TOKEN || "proxy-injected";
const auth = { Authorization: `Bearer ${token}` };

const ext = path.extname(videoPath).toLowerCase() === ".mov" ? "mov" : "mp4";
const mediaType = ext === "mov" ? "video/quicktime" : "video/mp4";
const post = JSON.parse(await readFile(postPath, "utf8"));
const bytes = await readFile(videoPath);
const key = `social/${randomUUID()}.${ext}`;

await upload(key, new Blob([bytes], { type: mediaType }), {
  access: "private",
  handleUploadUrl: `${site}/api/admin/blob-upload`,
  headers: auth,
  contentType: mediaType,
  multipart: bytes.length > 8 * 1024 * 1024,
});

const res = await fetch(`${site}/api/social/drafts`, {
  method: "POST",
  headers: { ...auth, "Content-Type": "application/json" },
  body: JSON.stringify({ ...post, mediaKey: key, mediaType }),
});
const body = await res.json().catch(() => ({}));
if (!res.ok) {
  console.error(`Draft not created (${res.status}):`, body.error ?? body);
  process.exit(1);
}
console.log(`Draft(s) created: ${body.drafts.map((d) => `${d.platform} ${d.id}`).join(", ")}. Review at ${site}/admin/social`);
