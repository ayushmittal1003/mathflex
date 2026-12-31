"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { deleteStoredFile, saveFile } from "@/lib/storage";
import { PLATFORM_LABEL, SOCIAL_MAX_BYTES, connectInstagram, createPosts, publishPost } from "@/lib/social";
import type { SocialPlatform } from "@/generated/prisma/enums";

// Admin → Social media. Every action needs the "social" permission and is written to the activity log.

const PATH = "/admin/social";
const done = (msg: string) => redirect(`${PATH}?msg=${encodeURIComponent(msg)}`);

// "2026-12-24T19:30" from a datetime-local input, read as India time.
function istDate(v: FormDataEntryValue | null) {
  const s = String(v ?? "");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return null;
  const d = new Date(`${s}:00+05:30`);
  return Number.isNaN(d.getTime()) ? null : d;
}

type Result = { error: string } | { ok: true; count: number } | undefined;

// Saves the post(s) after the video is uploaded: straight to Blob from the browser (key given), or
// through this action for local development (file given).
export async function createSocialPosts(_prev: Result, form: FormData): Promise<Result> {
  const me = await requireStaff("social");
  try {
    let key = String(form.get("mediaKey") ?? "");
    let mediaType = String(form.get("mediaType") ?? "video/mp4");
    const file = form.get("file");
    if (!key && file instanceof File && file.size) {
      if (file.size > SOCIAL_MAX_BYTES) return { error: "The video is larger than 250 MB." };
      if (!["video/mp4", "video/quicktime"].includes(file.type)) return { error: "Upload an MP4 or MOV video." };
      const saved = await saveFile(new File([file], file.type === "video/quicktime" ? "video.mov" : "video.mp4", { type: file.type }), "social");
      key = saved.key;
      mediaType = file.type;
    }
    if (!key) return { error: "Choose a video to upload." };
    const platforms = form.getAll("platform").map(String).filter((p): p is SocialPlatform => p === "YOUTUBE" || p === "INSTAGRAM");
    const posts = await createPosts({
      mediaKey: key, mediaType, platforms,
      title: String(form.get("title") ?? ""), caption: String(form.get("caption") ?? ""), privacy: String(form.get("privacy") ?? "public"),
      note: String(form.get("note") ?? ""), source: "admin", createdById: me.id,
    });
    await audit(me, "social.create", `Added a ${posts.map((p) => PLATFORM_LABEL[p.platform]).join(" + ")} post as a draft`, { entity: "social", id: posts[0]?.id });
    revalidatePath(PATH);
    return { ok: true, count: posts.length };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// Approve a draft: publish now, or schedule it for a time (India time).
export async function approveSocialPost(form: FormData) {
  const me = await requireStaff("social");
  const id = String(form.get("id") ?? "");
  const when = form.get("when") === "schedule" ? istDate(form.get("scheduledAt")) : new Date();
  if (!when) done("error:Pick a date and time to schedule it.");
  const r = await db.socialPost.updateMany({
    where: { id, status: { in: ["DRAFT", "FAILED", "CANCELLED", "SCHEDULED"] } },
    data: { status: "SCHEDULED", scheduledAt: when, approvedById: me.id, approvedAt: new Date(), error: null, containerId: null },
  });
  if (!r.count) done("error:That post can't be approved now (it may already be published).");
  const post = (await db.socialPost.findUnique({ where: { id } }))!;
  const label = `${PLATFORM_LABEL[post.platform]} post “${(post.title || post.caption).slice(0, 60)}”`;
  if (form.get("when") === "schedule") {
    await audit(me, "social.schedule", `Scheduled ${label} for ${when!.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}`, { entity: "social", id });
    revalidatePath(PATH);
    done(`ok:Scheduled. It goes out at the chosen time.`);
  }
  const out = await publishPost(id);
  const outcome = out?.status === "PUBLISHED" ? "Published" : out?.status === "PUBLISHING" ? "Sent (Instagram processing)" : "Tried to publish (failed)";
  await audit(me, "social.publish", `${outcome} ${label}${out?.externalUrl ? ` · ${out.externalUrl}` : ""}`, { entity: "social", id });
  revalidatePath(PATH);
  if (out?.status === "PUBLISHED") done(`ok:Published on ${PLATFORM_LABEL[post.platform]}.`);
  if (out?.status === "PUBLISHING") done("ok:Instagram is still processing the video. It will be published on the next run.");
  done(`error:${out?.error ?? "Publishing failed."}`);
}

export async function cancelSocialPost(form: FormData) {
  const me = await requireStaff("social");
  const id = String(form.get("id") ?? "");
  const r = await db.socialPost.updateMany({ where: { id, status: { in: ["DRAFT", "SCHEDULED", "FAILED"] } }, data: { status: "CANCELLED" } });
  if (r.count) await audit(me, "social.cancel", "Cancelled a social post", { entity: "social", id });
  revalidatePath(PATH);
}

// Deletes a post that never went out; the video file goes too once no other post uses it.
export async function deleteSocialPost(form: FormData) {
  const me = await requireStaff("social");
  const id = String(form.get("id") ?? "");
  const post = await db.socialPost.findUnique({ where: { id } });
  if (!post || post.status === "PUBLISHED" || post.status === "PUBLISHING") return;
  await db.socialPost.delete({ where: { id } });
  if (!(await db.socialPost.count({ where: { mediaKey: post.mediaKey } }))) await deleteStoredFile(post.mediaKey).catch(() => {});
  await audit(me, "social.delete", `Deleted a ${PLATFORM_LABEL[post.platform]} post`, { entity: "social", id });
  revalidatePath(PATH);
}

export async function checkInstagram() {
  const me = await requireStaff("social");
  try {
    const acc = await connectInstagram(me.id);
    await audit(me, "social.connect", `Connected Instagram ${acc.handle ?? acc.name}`, { entity: "social", id: acc.externalId });
  } catch (e) {
    done(`error:${(e as Error).message}`);
  }
  done("ok:Instagram is connected.");
}

export async function disconnectSocial(form: FormData) {
  const me = await requireStaff("social");
  const platform = String(form.get("platform")) as SocialPlatform;
  if (platform !== "YOUTUBE" && platform !== "INSTAGRAM") return;
  await db.socialAccount.deleteMany({ where: { platform } });
  await audit(me, "social.disconnect", `Disconnected ${PLATFORM_LABEL[platform]}`, { entity: "social" });
  done(`ok:${PLATFORM_LABEL[platform]} disconnected.`);
}
