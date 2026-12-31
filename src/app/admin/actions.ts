"use server";
// Every admin mutation lives here. Each one re-checks the admin session itself —
// server actions are public endpoints, so the layout's check alone isn't enough.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { can, isStaff } from "@/lib/permissions";
import { saveMentorPrivate } from "@/lib/mentor-private";
import { saveSetting, getSettings, BOT_PROMPT_MAX, BOT_KNOWLEDGE_MAX, type Settings } from "@/lib/settings";
import { saveFile, readStoredFile, keyFromUrl, urlForKey, deleteStoredFile } from "@/lib/storage";
import { bunnyConfigured, bunnyHealth, bunnyVideoInfo, createBunnyUpload, normalizeBunnyRef } from "@/lib/video";
import { extractKnowledge } from "@/lib/flexcare";
import { fulfilOrder } from "@/lib/orders";
import { cashfreeConfigured } from "@/lib/cashfree";
import { syncCashfreeOrder } from "@/lib/payments";
import { bool, date, int, list, num, optInt, slugify, str } from "@/lib/form";
import type { AnswerFormat, BannerKind, CouponType, QuestionType, ResourceType, VideoProvider } from "@/generated/prisma/enums";

const refreshSite = () => revalidatePath("/", "layout");

/* ---------------- Chapters ---------------- */

const THUMBNAIL_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

// Sets the chapter's thumbnail from the "file" field, or removes it when there is no file.
export async function setChapterThumbnail(chapterId: string, form: FormData): Promise<{ error?: string; url?: string | null }> {
  const me = await requireStaff("content");
  const file = form.get("file");
  let coverImage: string | null = null;
  if (file instanceof File && file.size > 0) {
    const ext = THUMBNAIL_TYPES[file.type];
    if (!ext) return { error: "Use a PNG, JPG or WebP image." };
    if (file.size > 4 * 1024 * 1024) return { error: "That image is over 4 MB." };
    try {
      coverImage = (await saveFile(new File([file], `thumbnail.${ext}`, { type: file.type }), "images")).url;
    } catch (e) {
      console.error("thumbnail upload failed", e);
      return { error: "The upload failed. Please try again." };
    }
  }
  const saved = await db.chapter.update({ where: { id: chapterId }, data: { coverImage } });
  await audit(me, "chapter.update", `${coverImage ? "Set" : "Removed"} the thumbnail of “${saved.title}”`, { entity: "chapter", id: saved.id });
  refreshSite();
  return { url: coverImage };
}

export async function saveChapter(form: FormData) {
  const me = await requireStaff("content");
  const id = str(form, "id");
  const title = str(form, "title");
  const cover = form.get("coverFile");
  let coverImage: string | null | undefined = undefined;
  if (cover instanceof File && cover.size > 0) coverImage = (await saveFile(cover, "images")).url;
  if (bool(form, "removeCover")) coverImage = null;

  const data = {
    title,
    slug: slugify(str(form, "slug") || title),
    classLevel: int(form, "classLevel", 11),
    tagline: str(form, "tagline"),
    description: str(form, "description"),
    price: int(form, "price"),
    mrp: int(form, "mrp"),
    validityDays: int(form, "validityDays", 90),
    coverFrom: str(form, "coverFrom") || "#FF2E63",
    coverTo: str(form, "coverTo") || "#7C3AED",
    symbol: str(form, "symbol") || "∫",
    jeeWeightage: num(form, "jeeWeightage"),
    difficulty: int(form, "difficulty", 2),
    topTopics: list(form, "topTopics"),
    testMapping: list(form, "testMapping"),
    isPublished: bool(form, "isPublished"),
    isFeatured: bool(form, "isFeatured"),
    isTrending: bool(form, "isTrending"),
    isLowPriority: bool(form, "isLowPriority"),
    sortOrder: int(form, "sortOrder"),
    introVideoProvider: (str(form, "introVideoProvider") || null) as VideoProvider | null,
    introVideoRef: (str(form, "introVideoProvider") === "BUNNY" ? normalizeBunnyRef(str(form, "introVideoRef")) : str(form, "introVideoRef")) || null,
    ...(coverImage !== undefined ? { coverImage } : {}),
  };
  const saved = id ? await db.chapter.update({ where: { id }, data }) : await db.chapter.create({ data });
  await audit(me, id ? "chapter.update" : "chapter.create", `${id ? "Updated" : "Created"} chapter “${saved.title}”`, { entity: "chapter", id: saved.id });
  refreshSite();
  if (!id) redirect(`/admin/chapters/${saved.id}`);
}

export async function deleteChapter(id: string) {
  const me = await requireStaff("content");
  const sold = await db.entitlement.count({ where: { chapterId: id } });
  if (sold) {
    // Keep purchased content reachable for students; just hide it from the store.
    const c = await db.chapter.update({ where: { id }, data: { isPublished: false } });
    await audit(me, "chapter.hide", `Hid chapter “${c.title}” (bought by students, so not deleted)`, { entity: "chapter", id });
  } else {
    const c = await db.chapter.delete({ where: { id } });
    await audit(me, "chapter.delete", `Deleted chapter “${c.title}”`, { entity: "chapter", id });
  }
  refreshSite();
  redirect("/admin/chapters");
}

/* ---------------- Parts ---------------- */

export type PartState = { ok?: string; error?: string } | undefined;

export async function savePart(_: PartState, form: FormData): Promise<PartState> {
  const me = await requireStaff("content");
  try {
    return await savePartInner(me, form);
  } catch (e) {
    console.error("[savePart]", e);
    return { error: `Couldn't save this part: ${e instanceof Error ? e.message.split("\n").filter(Boolean).at(-1) : "unknown error"}` };
  }
}

async function savePartInner(me: Awaited<ReturnType<typeof requireStaff>>, form: FormData): Promise<PartState> {
  const id = str(form, "id");
  const chapterId = str(form, "chapterId");
  const order = int(form, "order", 1);
  const thumb = form.get("thumbFile");
  let thumbnailUrl: string | null | undefined = undefined;
  if (thumb instanceof File && thumb.size > 0) thumbnailUrl = (await saveFile(thumb, "images")).url;
  if (bool(form, "removeThumb")) thumbnailUrl = null;
  const data = {
    title: str(form, "title"),
    summary: str(form, "summary"),
    topics: list(form, "topics"),
    videoProvider: (str(form, "videoProvider") || "URL") as VideoProvider,
    videoRef: str(form, "videoProvider") === "BUNNY" ? normalizeBunnyRef(str(form, "videoRef")) : str(form, "videoRef"),
    durationSec: Math.round(num(form, "durationMin") * 60),
    isFreePreview: bool(form, "isFreePreview"),
    // Free viewers get this much of the video, from 2 to 5 minutes.
    previewSec: Math.min(300, Math.max(120, Math.round(num(form, "previewMin", 3) * 60))),
    ...(thumbnailUrl !== undefined ? { thumbnailUrl } : {}),
    xpReward: int(form, "xpReward", 100),
    requireWatch: bool(form, "requireWatch"),
    // The percentage box only exists while the rule is on; when it's off, keep the saved value.
    ...(form.has("watchThresholdPct") ? { watchThreshold: Math.min(1, Math.max(0.1, num(form, "watchThresholdPct", 90) / 100)) } : {}),
  };
  await db.$transaction(async (tx) => {
    // Swap orders if another part already uses this number.
    const clash = await tx.part.findFirst({ where: { chapterId, order, NOT: id ? { id } : undefined } });
    const current = id ? await tx.part.findUnique({ where: { id } }) : null;
    if (clash) {
      await tx.part.update({ where: { id: clash.id }, data: { order: -1 } });
    }
    if (id) await tx.part.update({ where: { id }, data: { ...data, order } });
    else await tx.part.create({ data: { ...data, order, chapterId } });
    if (clash) {
      const free = current?.order ?? ((await tx.part.aggregate({ where: { chapterId }, _max: { order: true } }))._max.order ?? 0) + 1;
      await tx.part.update({ where: { id: clash.id }, data: { order: free } });
    }
  });
  await audit(me, id ? "part.update" : "part.create", `${id ? "Updated" : "Added"} Part ${order} “${data.title}”`, { entity: "chapter", id: chapterId });
  refreshSite();
  return { ok: id ? "Saved." : "Part added." };
}

export async function deletePart(id: string) {
  const me = await requireStaff("content");
  const part = await db.part.delete({ where: { id } });
  await audit(me, "part.delete", `Deleted Part ${part.order} “${part.title}”`, { entity: "chapter", id: part.chapterId });
  refreshSite();
}

// Admin browser uploads straight to Bunny with this signed ticket.
// Returns the reason instead of throwing: thrown messages are hidden in production
// ("Minified React error #441"), which left admins guessing.
export async function startVideoUpload(title: string): Promise<{ ticket: Awaited<ReturnType<typeof createBunnyUpload>> } | { error: string }> {
  await requireStaff("content");
  if (!bunnyConfigured()) return { error: "Bunny Stream isn't configured. Add BUNNY_LIBRARY_ID and BUNNY_API_KEY to the environment." };
  try {
    return { ticket: await createBunnyUpload(title) };
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    console.error("[bunny] start upload:", m);
    if (/\b(401|403)\b/.test(m)) return { error: "Bunny rejected the API key. In Bunny → Stream → your library → API, copy that library's API Key into BUNNY_API_KEY (not the account key), check BUNNY_LIBRARY_ID matches, then redeploy. Admin → Video hosting → Test connection checks it." };
    if (/\b404\b/.test(m)) return { error: "Bunny can't find that video library. Check BUNNY_LIBRARY_ID (Bunny → Stream → your library → API → Library ID)." };
    return { error: "Couldn't start the upload with Bunny. Please try again in a minute." };
  }
}

export async function syncBunnyDuration(partId: string) {
  await requireStaff("content");
  const part = await db.part.findUniqueOrThrow({ where: { id: partId } });
  if (part.videoProvider !== "BUNNY" || !part.videoRef) return { ok: false, message: "This part isn't set to a Bunny video." };
  const info = await bunnyVideoInfo(part.videoRef);
  if (!info.ok) return info;
  const { durationSec, ready, encodeProgress, title } = info.data;
  if (durationSec) await db.part.update({ where: { id: partId }, data: { durationSec } });
  refreshSite();
  return { ok: true, message: ready ? `Synced “${title}” · ${Math.max(1, Math.round(durationSec / 60))} min` : `Still encoding on Bunny (${encodeProgress}%). Try again shortly.` };
}

export async function testBunnyConnection() {
  await requireStaff("video");
  const r = await bunnyHealth();
  return r.ok ? { ok: true, message: `Connected. Your library has ${r.data.videos} video${r.data.videos === 1 ? "" : "s"}.` } : r;
}

/* ---------------- Questions ---------------- */

// Filled options in order, plus a map from the form's A-D slot to the saved index,
// so a blank slot (e.g. only A, B, D filled) doesn't shift the answer key.
function packOptions(raw: string[]) {
  const options: string[] = [];
  const slot = new Map<number, number>();
  raw.forEach((o, i) => {
    if (!o) return;
    slot.set(i, options.length);
    options.push(o);
  });
  return { options, slot };
}

export async function saveQuestion(form: FormData) {
  const me = await requireStaff("questions");
  const id = str(form, "id");
  const format = (["SINGLE", "MULTIPLE", "NUMERICAL"].includes(str(form, "format")) ? str(form, "format") : "SINGLE") as AnswerFormat;
  const { options, slot } = packOptions([0, 1, 2, 3].map((i) => str(form, `option${i}`)));
  const correctIndices = form.getAll("correctIndices").map((v) => slot.get(Number(v))).filter((v): v is number => v !== undefined);
  const numericAnswer = format === "NUMERICAL" ? num(form, "numericAnswer", NaN) : NaN;
  if (format === "MULTIPLE" && !correctIndices.length) throw new Error("Tick at least one correct option.");
  if (format === "NUMERICAL" && !Number.isFinite(numericAnswer)) throw new Error("Enter the numerical answer.");
  const data = {
    chapterId: str(form, "chapterId"),
    // Part practice sets use the single-correct player, so other formats stay in the Q bank.
    partId: format === "SINGLE" ? str(form, "partId") || null : null,
    type: (str(form, "type") || "DPP") as QuestionType,
    format,
    exam: str(form, "exam") || null,
    year: optInt(form, "year"),
    topic: str(form, "topic") || null,
    difficulty: int(form, "difficulty", 2),
    prompt: str(form, "prompt"),
    options: format === "NUMERICAL" ? [] : options,
    correctIndex: format === "SINGLE" ? slot.get(int(form, "correctIndex")) ?? 0 : 0,
    correctIndices: format === "MULTIPLE" ? correctIndices.sort((a, b) => a - b) : [],
    numericAnswer: format === "NUMERICAL" ? numericAnswer : null,
    tolerance: format === "NUMERICAL" ? Math.abs(num(form, "tolerance")) : 0,
    solution: str(form, "solution"),
    xp: int(form, "xp", 10),
    isPublished: bool(form, "isPublished"),
  };
  const q = id ? await db.question.update({ where: { id }, data }) : await db.question.create({ data });
  await audit(me, id ? "question.update" : "question.create", `${id ? "Edited" : "Added"} ${q.type} question: “${q.prompt.slice(0, 80)}”`, { entity: "question", id: q.id, meta: { chapterId: q.chapterId } });
  revalidatePath(`/admin/chapters/${data.chapterId}`);
  revalidatePath("/admin/questions");
}

export async function deleteQuestion(id: string) {
  const me = await requireStaff("questions");
  const q = await db.question.delete({ where: { id } });
  await audit(me, "question.delete", `Deleted question: “${q.prompt.slice(0, 80)}”`, { entity: "question", id, meta: { chapterId: q.chapterId } });
  revalidatePath(`/admin/chapters/${q.chapterId}`);
  revalidatePath("/admin/questions");
}

export async function setQuestionPublished(id: string, isPublished: boolean) {
  const me = await requireStaff("questions");
  const q = await db.question.update({ where: { id }, data: { isPublished } });
  await audit(me, isPublished ? "question.publish" : "question.hide", `${isPublished ? "Published" : "Hid"} question: “${q.prompt.slice(0, 80)}”`, { entity: "question", id });
  revalidatePath(`/admin/chapters/${q.chapterId}`);
  revalidatePath("/admin/questions");
}

// Bulk import. One question per line, tab- or pipe-separated:
// type | part | prompt | A | B | C | D | answer | solution | exam | year | difficulty(1-3) | topic
// answer: "B" single correct · "A,C" (or "AC") multi-correct · "=2.5" or "=2.5~0.01" numerical (± tolerance)
export async function importQuestions(_: unknown, form: FormData) {
  const me = await requireStaff("questions");
  const chapterId = str(form, "chapterId");
  const parts = await db.part.findMany({ where: { chapterId } });
  const lines = str(form, "rows").split("\n").map((l) => l.trim()).filter(Boolean);
  const errors: string[] = [];
  let created = 0;
  for (const [n, line] of lines.entries()) {
    const c = line.includes("\t") ? line.split("\t") : line.split("|");
    const cols = c.map((x) => x.trim());
    if (cols.length < 8) {
      errors.push(`Line ${n + 1}: expected at least 8 columns`);
      continue;
    }
    const [type, partOrder, prompt, a, b, cc, d, answer, solution = "", exam = "", year = "", diff = "2", topic = ""] = cols;
    const { options, slot } = packOptions([a, b, cc, d]);
    let format: AnswerFormat = "SINGLE";
    let correctIndex = 0;
    let correctIndices: number[] = [];
    let numericAnswer: number | null = null;
    let tolerance = 0;
    const numeric = answer.match(/^=\s*(-?[\d.]+)(?:\s*~\s*([\d.]+))?$/);
    const letters = answer.toUpperCase().replace(/[\s,]/g, "");
    if (numeric) {
      format = "NUMERICAL";
      numericAnswer = Number(numeric[1]);
      tolerance = numeric[2] ? Number(numeric[2]) : 0;
      if (!Number.isFinite(numericAnswer)) {
        errors.push(`Line ${n + 1}: numerical answer must look like =2.5`);
        continue;
      }
    } else if (/^[A-D]+$/.test(letters)) {
      const picks = [...new Set(letters.split("").map((l) => slot.get("ABCD".indexOf(l))))];
      if (picks.some((p) => p === undefined)) {
        errors.push(`Line ${n + 1}: answer points at an empty option`);
        continue;
      }
      if (picks.length === 1) correctIndex = picks[0]!;
      else {
        format = "MULTIPLE";
        correctIndices = (picks as number[]).sort((a, b) => a - b);
      }
    } else {
      errors.push(`Line ${n + 1}: answer must be A-D, several letters like A,C, or =number`);
      continue;
    }
    await db.question.create({
      data: {
        chapterId,
        partId: format === "SINGLE" ? parts.find((p) => p.order === Number(partOrder))?.id ?? null : null,
        type: type.toUpperCase() === "PYQ" ? "PYQ" : "DPP",
        format,
        prompt,
        options: format === "NUMERICAL" ? [] : options,
        correctIndex,
        correctIndices,
        numericAnswer,
        tolerance,
        solution,
        exam: exam || null,
        year: year ? Number(year) : null,
        difficulty: Math.min(3, Math.max(1, Number(diff) || 2)),
        topic: topic || null,
      },
    });
    created++;
  }
  if (created) await audit(me, "question.import", `Imported ${created} questions${errors.length ? ` (${errors.length} lines skipped)` : ""}`, { entity: "chapter", id: chapterId });
  revalidatePath(`/admin/chapters/${chapterId}`);
  revalidatePath("/admin/questions");
  return { created, errors };
}

/* ---------------- Resources (PDF notes, mind maps) ---------------- */

const ALLOWED_RESOURCE_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"];

type ResourceMeta = { chapterId: string; type: string; title: string; requiresPurchase: boolean; includeInChatbot: boolean };

// Shared by both upload paths: create the row, then teach MathMate what's inside.
async function registerResource(me: { id: string; name: string; email: string }, meta: ResourceMeta, stored: { url: string; mimeType: string; size: number }, bytes: () => Promise<Buffer>) {
  const res = await db.resource.create({
    data: {
      chapterId: meta.chapterId || null,
      type: (meta.type || "NOTES") as ResourceType,
      title: meta.title,
      fileUrl: stored.url,
      mimeType: stored.mimeType,
      sizeBytes: stored.size,
      requiresPurchase: meta.requiresPurchase,
      includeInChatbot: meta.includeInChatbot,
    },
  });
  let extracted = false;
  if (res.includeInChatbot) {
    try {
      const text = await extractKnowledge(await bytes(), stored.mimeType, meta.title);
      if (text) {
        await db.resource.update({ where: { id: res.id }, data: { knowledgeText: text } });
        extracted = true;
      }
    } catch (e) {
      console.error("Knowledge extraction failed", e);
    }
  }
  await audit(me, "resource.upload", `Uploaded “${res.title}”`, { entity: "chapter", id: res.chapterId });
  refreshSite();
  return { ok: true as const, extracted };
}

// Local/dev path: the file comes through the server action.
export async function uploadResource(_: unknown, form: FormData) {
  const me = await requireStaff("content");
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a PDF or image to upload." };
  if (file.size > 30 * 1024 * 1024) return { error: "Max file size is 30 MB." };
  if (!ALLOWED_RESOURCE_TYPES.includes(file.type)) return { error: "Upload a PDF, PNG, JPG or WEBP." };
  const stored = await saveFile(file, "resources");
  const meta = {
    chapterId: str(form, "chapterId"),
    type: str(form, "type"),
    title: str(form, "title") || file.name.replace(/\.[^.]+$/, ""),
    requiresPurchase: bool(form, "requiresPurchase"),
    includeInChatbot: bool(form, "includeInChatbot"),
  };
  return registerResource(me, meta, stored, async () => Buffer.from(await file.arrayBuffer()));
}

// Vercel path: the browser already uploaded the file to Blob; we just record it.
export async function registerUploadedResource(input: ResourceMeta & { key: string; mimeType: string; size: number }) {
  const me = await requireStaff("content");
  if (!/^resources\/[\w-]+\.(pdf|png|jpe?g|webp)$/.test(input.key)) return { error: "Bad upload." };
  if (!ALLOWED_RESOURCE_TYPES.includes(input.mimeType)) return { error: "Upload a PDF, PNG, JPG or WEBP." };
  return registerResource(
    me,
    { ...input, title: input.title.trim() || "Notes" },
    { url: urlForKey(input.key), mimeType: input.mimeType, size: input.size },
    () => readStoredFile(input.key),
  );
}

export async function updateResource(form: FormData) {
  const me = await requireStaff("content");
  const r = await db.resource.update({
    where: { id: str(form, "id") },
    data: {
      title: str(form, "title"),
      type: str(form, "type") as ResourceType,
      knowledgeText: str(form, "knowledgeText"),
      includeInChatbot: bool(form, "includeInChatbot"),
      requiresPurchase: bool(form, "requiresPurchase"),
      isPublished: bool(form, "isPublished"),
    },
  });
  await audit(me, "resource.update", `Edited notes “${r.title}”`, { entity: "chapter", id: r.chapterId });
  refreshSite();
}

export async function reextractResource(id: string) {
  await requireStaff("content");
  const r = await db.resource.findUniqueOrThrow({ where: { id } });
  const key = keyFromUrl(r.fileUrl);
  if (!key) return { ok: false };
  const text = await extractKnowledge(await readStoredFile(key), r.mimeType, r.title);
  if (text) await db.resource.update({ where: { id }, data: { knowledgeText: text } });
  refreshSite();
  return { ok: !!text };
}

export async function deleteResource(id: string) {
  const me = await requireStaff("content");
  const r = await db.resource.delete({ where: { id } });
  await audit(me, "resource.delete", `Deleted notes “${r.title}”`, { entity: "chapter", id: r.chapterId });
  const key = keyFromUrl(r.fileUrl);
  if (key) await deleteStoredFile(key).catch((e) => console.error("file delete failed", e));
  refreshSite();
}

/* ---------------- Courses ---------------- */

export async function saveCourse(form: FormData) {
  const me = await requireStaff("courses");
  const id = str(form, "id");
  const title = str(form, "title");
  const chapterIds = form.getAll("chapterIds").map(String);
  const data = {
    title,
    slug: slugify(str(form, "slug") || title),
    subtitle: str(form, "subtitle"),
    description: str(form, "description"),
    price: int(form, "price"),
    mrp: int(form, "mrp"),
    validityDays: int(form, "validityDays", 365),
    coverFrom: str(form, "coverFrom"),
    coverTo: str(form, "coverTo"),
    highlights: list(form, "highlights"),
    isPublished: bool(form, "isPublished"),
    isFeatured: bool(form, "isFeatured"),
    sortOrder: int(form, "sortOrder"),
  };
  await db.$transaction(async (tx) => {
    const c = id ? await tx.course.update({ where: { id }, data }) : await tx.course.create({ data });
    await tx.courseChapter.deleteMany({ where: { courseId: c.id } });
    await tx.courseChapter.createMany({ data: chapterIds.map((chapterId) => ({ courseId: c.id, chapterId })) });
  });
  await audit(me, id ? "course.update" : "course.create", `${id ? "Updated" : "Created"} course “${title}” (${chapterIds.length} chapters)`, { entity: "course", id: id || null });
  refreshSite();
  redirect("/admin/courses");
}

export async function deleteCourse(id: string) {
  const me = await requireStaff("courses");
  const sold = await db.entitlement.count({ where: { courseId: id } });
  const c = sold ? await db.course.update({ where: { id }, data: { isPublished: false } }) : await db.course.delete({ where: { id } });
  await audit(me, sold ? "course.hide" : "course.delete", `${sold ? "Hid" : "Deleted"} course “${c.title}”`, { entity: "course", id });
  refreshSite();
  redirect("/admin/courses");
}

/* ---------------- Coupons ---------------- */

export type CouponState = { ok?: string; error?: string } | undefined;

export async function saveCoupon(_: CouponState, form: FormData): Promise<CouponState> {
  const me = await requireStaff("coupons");
  const id = str(form, "id");
  const data = {
    code: str(form, "code").toUpperCase().replace(/\s+/g, ""),
    description: str(form, "description"),
    type: (str(form, "type") === "FLAT" ? "FLAT" : "PERCENT") as CouponType,
    value: int(form, "value"),
    maxDiscount: optInt(form, "maxDiscount"),
    minAmount: Math.max(0, int(form, "minAmount")),
    usageLimit: optInt(form, "usageLimit"),
    perUserLimit: Math.max(1, int(form, "perUserLimit", 1)),
    startsAt: date(form, "startsAt"),
    endsAt: date(form, "endsAt"),
    isActive: bool(form, "isActive"),
    isPublic: bool(form, "isPublic"),
  };
  if (!/^[A-Z0-9_-]{3,30}$/.test(data.code)) return { error: "Use 3–30 letters, numbers, - or _ for the code." };
  if (data.type === "PERCENT" && (data.value < 1 || data.value > 100)) return { error: "A percent coupon must be between 1 and 100." };
  if (data.type === "FLAT" && data.value < 1) return { error: "A flat discount must be at least ₹1." };
  if (data.maxDiscount !== null && data.maxDiscount < 1) return { error: "Max discount must be at least ₹1, or leave it blank." };
  if (data.usageLimit !== null && data.usageLimit < 1) return { error: "Total uses must be at least 1, or leave it blank for unlimited." };
  if (data.startsAt && data.endsAt && data.endsAt <= data.startsAt) return { error: "The end time must be after the start time." };

  const clash = await db.coupon.findUnique({ where: { code: data.code }, select: { id: true } });
  if (clash && clash.id !== id) return { error: `A coupon with code ${data.code} already exists. Open it in the list above to edit it.` };

  let c;
  try {
    c = id ? await db.coupon.update({ where: { id }, data }) : await db.coupon.create({ data });
  } catch (e) {
    // Two saves racing on the same new code.
    if ((e as { code?: string }).code === "P2002") return { error: `A coupon with code ${data.code} already exists.` };
    throw e;
  }
  await audit(me, id ? "coupon.update" : "coupon.create", `${id ? "Updated" : "Created"} coupon ${c.code} (${c.type === "PERCENT" ? `${c.value}%` : `₹${c.value}`}${c.isActive ? "" : ", inactive"})`, { entity: "coupon", id: c.id });
  revalidatePath("/admin/coupons");
  return { ok: id ? `Saved ${c.code}.` : `Created ${c.code}.` };
}

export async function deleteCoupon(id: string) {
  const me = await requireStaff("coupons");
  const c = await db.coupon.delete({ where: { id } });
  await audit(me, "coupon.delete", `Deleted coupon ${c.code}`, { entity: "coupon", id });
  revalidatePath("/admin/coupons");
}

/* ---------------- Banners ---------------- */

export async function saveBanner(form: FormData) {
  const me = await requireStaff("banners");
  const id = str(form, "id");
  const img = form.get("imageFile");
  let imageUrl: string | null | undefined;
  if (img instanceof File && img.size > 0) imageUrl = (await saveFile(img, "images")).url;
  const data = {
    kind: str(form, "kind") as BannerKind,
    title: str(form, "title"),
    subtitle: str(form, "subtitle"),
    ctaText: str(form, "ctaText"),
    ctaHref: str(form, "ctaHref"),
    colorFrom: str(form, "colorFrom") || "#FF2E63",
    colorTo: str(form, "colorTo") || "#7C3AED",
    isActive: bool(form, "isActive"),
    startsAt: date(form, "startsAt"),
    endsAt: date(form, "endsAt"),
    sortOrder: int(form, "sortOrder"),
    ...(imageUrl !== undefined ? { imageUrl } : {}),
  };
  const b = id ? await db.banner.update({ where: { id }, data }) : await db.banner.create({ data });
  await audit(me, id ? "banner.update" : "banner.create", `${id ? "Updated" : "Created"} ${b.kind.toLowerCase()} banner “${b.title}”${b.isActive ? "" : " (inactive)"}`, { entity: "banner", id: b.id });
  refreshSite();
}

const HEX = /^#[0-9a-f]{6}$/i;

// The top strip's look and whether it shows. Its messages are the MARQUEE banners above.
export async function saveStrip(form: FormData) {
  const me = await requireStaff("banners");
  const cur = await getSettings();
  const brand = bool(form, "brand");
  const colour = (k: string, fallback: string) => (HEX.test(str(form, k)) ? str(form, k) : fallback);
  const strip = { from: brand ? "" : colour("from", "#FF2E63"), to: brand ? "" : colour("to", "#FF8A3D"), text: colour("text", "#FFFFFF") };
  const on = bool(form, "show");
  await Promise.all([saveSetting("strip", strip), saveSetting("features", { ...cur.features, marquee: on })]);
  await audit(me, "banner.strip", `Top strip ${on ? "shown" : "hidden"}, colours ${brand ? "brand gradient" : `${strip.from} → ${strip.to}`}, text ${strip.text}`, { entity: "banner" });
  refreshSite();
}

export async function deleteBanner(id: string) {
  const me = await requireStaff("banners");
  const b = await db.banner.delete({ where: { id } });
  await audit(me, "banner.delete", `Deleted banner “${b.title}”`, { entity: "banner", id });
  refreshSite();
}

/* ---------------- Rewards ---------------- */

// Tier targets and reward text. Tier keys stay fixed so existing claims keep pointing at the right tier.
export async function saveRewardTiers(form: FormData) {
  const me = await requireStaff("students");
  const cur = await getSettings();
  const tiers = cur.rewards.tiers.map((t) => ({
    ...t,
    name: str(form, `${t.key}.name`) || t.name,
    parts: Math.max(1, int(form, `${t.key}.parts`, t.parts)),
    correct: Math.max(1, int(form, `${t.key}.correct`, t.correct)),
    streak: Math.max(1, int(form, `${t.key}.streak`, t.streak)),
    reward: str(form, `${t.key}.reward`) || t.reward,
  }));
  await saveSetting("rewards", { tiers });
  await audit(me, "rewards.update", `Updated reward tiers: ${tiers.map((t) => `${t.name} ${t.parts}/${t.correct}/${t.streak}`).join(", ")}`, { entity: "rewards" });
  revalidatePath("/admin/rewards");
  revalidatePath("/rewards");
}

export async function setRewardClaim(id: string, status: "SENT" | "DECLINED" | "REQUESTED") {
  const me = await requireStaff("students");
  const c = await db.rewardClaim.update({ where: { id }, data: { status, handledAt: status === "REQUESTED" ? null : new Date() }, include: { user: { select: { name: true } } } });
  await audit(me, "rewards.claim", `Marked ${c.tier.toLowerCase()} reward for ${c.user.name} as ${status.toLowerCase()}`, { entity: "user", id: c.userId, meta: { claimId: id } });
  revalidatePath("/admin/rewards");
}

/* ---------------- Orders ---------------- */

export async function markOrderPaid(id: string) {
  const me = await requireStaff("orders");
  await fulfilOrder(id, { txnId: "MANUAL", raw: { manual: true, at: new Date().toISOString(), by: me.email } });
  const o = await db.order.findUniqueOrThrow({ where: { id } });
  await audit(me, "order.markPaid", `Marked order ${o.orderNo} as paid (₹${o.total})`, { entity: o.userId ? "user" : "order", id: o.userId ?? id, meta: { orderId: id } });
  revalidatePath("/admin/orders");
}

export async function refundOrder(id: string) {
  const me = await requireStaff("orders");
  const [, o] = await db.$transaction([
    db.entitlement.deleteMany({ where: { orderId: id } }),
    db.order.update({ where: { id }, data: { status: "REFUNDED" } }),
  ]);
  await audit(me, "order.refund", `Refunded order ${o.orderNo} (₹${o.total}) and removed its access`, { entity: o.userId ? "user" : "order", id: o.userId ?? id, meta: { orderId: id } });
  revalidatePath("/admin/orders");
}

// Ask Cashfree for the real status of a pending order (e.g. if a webhook was missed).
const RECHECK_MESSAGE: Record<string, string> = {
  PAID: "Cashfree confirms this payment. The order is now Paid and access is granted.",
  PENDING: "Cashfree has no successful payment for this order yet.",
  FAILED: "Cashfree reports this payment as failed or expired.",
  MISMATCH: "Cashfree's amount differs from the order total, so access was NOT granted. Check the order in Cashfree.",
  NOT_FOUND: "Cashfree has no order with this number. It may belong to the other (sandbox/live) environment.",
  ERROR: "Couldn't reach Cashfree or it rejected our keys. Check the Cashfree keys and CASHFREE_ENV in Vercel.",
};

export async function recheckPayment(id: string): Promise<string> {
  const me = await requireStaff("orders");
  const order = await db.order.findUniqueOrThrow({ where: { id } });
  if (order.gateway !== "cashfree" || !cashfreeConfigured()) return "Cashfree isn't configured on this server.";
  const result = await syncCashfreeOrder(order.orderNo);
  await audit(me, "order.recheck", `Re-checked order ${order.orderNo} with Cashfree: ${result}`, { entity: order.userId ? "user" : "order", id: order.userId ?? id, meta: { orderId: id } });
  revalidatePath("/admin/orders");
  return RECHECK_MESSAGE[result] ?? result;
}

/* ---------------- Students ---------------- */

export async function setBlocked(userId: string, blocked: boolean) {
  const me = await requireStaff("students");
  if (me.id === userId) return;
  const target = await db.user.findUniqueOrThrow({ where: { id: userId } });
  // Blocking a team member is a team decision, not a support one.
  if (isStaff(target.role) && !can(me.role, "team")) throw new Error("Only a super admin can block a team member.");
  await db.user.update({ where: { id: userId }, data: { isBlocked: blocked } });
  await audit(me, blocked ? "user.block" : "user.unblock", `${blocked ? "Blocked" : "Unblocked"} ${target.name} (${target.email})`, { entity: "user", id: userId });
  revalidatePath(`/admin/students/${userId}`);
}

// Permanent. Progress, attempts and access go with the account (cascade). Paid or refunded
// orders are financial records, so those students can only be blocked, never deleted.
export async function deleteStudent(userId: string) {
  const me = await requireStaff("students");
  if (me.id === userId) return;
  const target = await db.user.findUniqueOrThrow({ where: { id: userId } });
  if (isStaff(target.role)) throw new Error("Remove them from the team first, then delete the account.");
  const settled = await db.order.count({ where: { userId, status: { in: ["PAID", "REFUNDED"] } } });
  if (settled) throw new Error("This student has paid orders, which we must keep for accounts. Block the account instead.");
  await db.$transaction([
    db.order.deleteMany({ where: { userId } }),
    db.user.delete({ where: { id: userId } }),
  ]);
  await audit(me, "user.delete", `Deleted ${target.name} (${target.email})`, { entity: "user", id: userId });
  revalidatePath("/admin/students");
  redirect("/admin/students");
}

// Shared by the single and bulk grant forms. Returns the entitlements created.
async function grant(me: { id: string; name: string; email: string }, userIds: string[], target: string, days: number, note: string) {
  const [kind, id] = target.split(":");
  const item = kind === "course" ? await db.course.findUnique({ where: { id }, select: { title: true } }) : await db.chapter.findUnique({ where: { id }, select: { title: true } });
  if (!item || !userIds.length) return 0;
  const expiresAt = new Date(Date.now() + Math.max(1, days) * 86_400_000);
  await db.entitlement.createMany({
    data: userIds.map((userId) => ({ userId, source: "admin", grantedById: me.id, note, expiresAt, ...(kind === "course" ? { courseId: id } : { chapterId: id }) })),
  });
  for (const userId of userIds) {
    await audit(me, "access.grant", `Granted “${item.title}” for ${days} days${note ? ` · ${note}` : ""}`, { entity: "user", id: userId, meta: { target, days } });
  }
  return userIds.length;
}

export async function grantAccess(form: FormData) {
  const me = await requireStaff("access");
  const userId = str(form, "userId");
  await grant(me, [userId], str(form, "target"), int(form, "days", 365), str(form, "note"));
  revalidatePath(`/admin/students/${userId}`);
}

// Paste a list of emails (one per line, or comma-separated) and grant them all at once.
export async function bulkGrantAccess(_: unknown, form: FormData) {
  const me = await requireStaff("access");
  const emails = [...new Set(str(form, "emails").toLowerCase().split(/[\s,;]+/).filter((e) => e.includes("@")))];
  if (!emails.length) return { granted: [] as string[], missing: [] as string[], error: "Paste at least one email." };
  if (emails.length > 500) return { granted: [], missing: [], error: "Up to 500 emails at a time." };
  const users = await db.user.findMany({ where: { email: { in: emails } }, select: { id: true, email: true } });
  const found = new Set(users.map((u) => u.email));
  await grant(me, users.map((u) => u.id), str(form, "target"), int(form, "days", 365), str(form, "note"));
  revalidatePath("/admin/access");
  return { granted: users.map((u) => u.email), missing: emails.filter((e) => !found.has(e)), error: "" };
}

export async function revokeEntitlement(id: string) {
  const me = await requireStaff("access");
  const e = await db.entitlement.delete({ where: { id }, include: { chapter: { select: { title: true } }, course: { select: { title: true } } } });
  await audit(me, "access.revoke", `Revoked “${e.chapter?.title ?? e.course?.title}”`, { entity: "user", id: e.userId });
  revalidatePath(`/admin/students/${e.userId}`);
  revalidatePath("/admin/access");
}

export async function extendEntitlement(id: string, days: number) {
  const me = await requireStaff("access");
  const e = await db.entitlement.findUniqueOrThrow({ where: { id }, include: { chapter: { select: { title: true } }, course: { select: { title: true } } } });
  const base = Math.max(Date.now(), e.expiresAt.getTime());
  const expiresAt = new Date(base + days * 86_400_000);
  await db.entitlement.update({ where: { id }, data: { expiresAt } });
  await audit(me, "access.extend", `Extended “${e.chapter?.title ?? e.course?.title}” by ${days} days (now until ${expiresAt.toLocaleDateString("en-IN")})`, { entity: "user", id: e.userId });
  revalidatePath(`/admin/students/${e.userId}`);
}

/* ---------------- Mentorship ---------------- */

export async function updateBooking(form: FormData) {
  const me = await requireStaff("mentorship");
  const b = await db.mentorshipBooking.update({
    where: { id: str(form, "id") },
    data: { status: str(form, "status"), scheduledAt: date(form, "scheduledAt"), meetLink: str(form, "meetLink") || null, notes: str(form, "notes") },
  });
  await audit(me, "mentorship.update", `Mentorship call set to ${b.status}${b.scheduledAt ? ` for ${b.scheduledAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}` : ""}`, { entity: "user", id: b.userId });
  revalidatePath("/admin/mentorship");
}

/* ---------------- MathMate knowledge ---------------- */

export async function saveKnowledge(form: FormData) {
  const me = await requireStaff("flexcare");
  const id = str(form, "id");
  const data = { question: str(form, "question"), answer: str(form, "answer"), isActive: bool(form, "isActive") };
  const k = id ? await db.knowledgeEntry.update({ where: { id }, data }) : await db.knowledgeEntry.create({ data });
  await audit(me, id ? "flexcare.update" : "flexcare.create", `${id ? "Edited" : "Added"} MathMate answer: “${k.question.slice(0, 80)}”`, { entity: "flexcare", id: k.id });
  revalidatePath("/admin/flexcare");
}

export type BotWidgetState = { ok?: string; error?: string } | undefined;

// How the chat bubble looks: the photo, name, greeting and the starter questions.
export async function saveBotWidget(_: BotWidgetState, form: FormData): Promise<BotWidgetState> {
  const me = await requireStaff("flexcare");
  const cur = await getSettings();
  const file = form.get("avatarFile");
  let avatar = cur.chatbot.avatar;
  if (file instanceof File && file.size > 0) {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) return { error: "Please upload a PNG, JPG or WebP photo." };
    if (file.size > 3 * 1024 * 1024) return { error: "That photo is over 3 MB. Please use a smaller one." };
    avatar = (await saveFile(file, "images")).url;
  }
  if (bool(form, "removeAvatar")) avatar = "";
  const starters = list(form, "starters").map((x) => x.slice(0, 80)).slice(0, 6);
  await saveSetting("chatbot", {
    ...cur.chatbot,
    name: str(form, "name").slice(0, 30) || cur.chatbot.name,
    greeting: str(form, "greeting").slice(0, 300) || cur.chatbot.greeting,
    avatar,
    starters,
  });
  await audit(me, "settings.chatbot", "Updated the chatbot photo, name, greeting and starter questions", { entity: "settings", id: "chatbot" });
  refreshSite();
  return { ok: "Saved. The chat bubble on the site is updated." };
}

export type BotBrainState = { ok?: string; error?: string } | undefined;

// Free-text knowledge the bot should know (the base prompt is edited separately, with drafts and versions).
export async function saveBotBrain(_: BotBrainState, form: FormData): Promise<BotBrainState> {
  const me = await requireStaff("flexcare");
  const knowledge = str(form, "knowledge").slice(0, BOT_KNOWLEDGE_MAX);
  const cur = await getSettings();
  await saveSetting("chatbot", { ...cur.chatbot, knowledge });
  await audit(me, "settings.chatbot", "Updated the chatbot knowledge notes", { entity: "settings", id: "chatbot" });
  refreshSite();
  return { ok: "Saved. The bot uses this from its next reply." };
}

// Keep edits as a working draft; students keep getting the published prompt until it is published.
export async function saveBotDraft(text: string): Promise<BotBrainState> {
  const me = await requireStaff("flexcare");
  if (text.length > BOT_PROMPT_MAX) return { error: `The prompt is limited to ${BOT_PROMPT_MAX} characters.` };
  const cur = await getSettings();
  await saveSetting("chatbot", { ...cur.chatbot, draft: text === cur.chatbot.instructions ? null : text });
  await audit(me, "settings.chatbot", "Saved a draft of the chatbot base prompt", { entity: "settings", id: "chatbot" });
  revalidatePath("/admin/flexcare");
  return { ok: "Draft saved. Students still get the published prompt." };
}

export async function publishBotPrompt(text: string, note: string): Promise<BotBrainState> {
  const me = await requireStaff("flexcare");
  if (text.length > BOT_PROMPT_MAX) return { error: `The prompt is limited to ${BOT_PROMPT_MAX} characters.` };
  const cur = await getSettings();
  await db.botPromptVersion.create({ data: { authorName: me.name, note: note.trim().slice(0, 120), content: text } });
  await saveSetting("chatbot", { ...cur.chatbot, instructions: text, draft: null });
  await audit(me, "settings.chatbot", `Published a new chatbot base prompt${note.trim() ? ` · ${note.trim().slice(0, 80)}` : ""}`, { entity: "settings", id: "chatbot" });
  refreshSite();
  return { ok: "Published. The bot uses it from its next reply." };
}

export async function deleteKnowledge(id: string) {
  const me = await requireStaff("flexcare");
  const k = await db.knowledgeEntry.delete({ where: { id } });
  await audit(me, "flexcare.delete", `Deleted MathMate answer: “${k.question.slice(0, 80)}”`, { entity: "flexcare", id });
  revalidatePath("/admin/flexcare");
}

/* ---------------- Settings ---------------- */

// One entry of the Site videos card: the Bunny ID plus a new, kept or removed thumbnail.
async function siteVideoFrom(form: FormData, key: keyof Settings["siteVideos"], cur: Settings["siteVideos"]) {
  const videoId = normalizeBunnyRef(str(form, `siteVideos.${key}.VideoRef`));
  const file = form.get(`siteVideos.${key}.posterFile`);
  if (file instanceof File && file.size > 0) {
    const ext = THUMBNAIL_TYPES[file.type];
    if (!ext || file.size > 4 * 1024 * 1024) return { video: { ...cur[key], videoId }, failed: true };
    try {
      const poster = (await saveFile(new File([file], `thumbnail.${ext}`, { type: file.type }), "images")).url;
      return { video: { videoId, poster }, failed: false };
    } catch (e) {
      console.error("video thumbnail upload failed", e);
      return { video: { ...cur[key], videoId }, failed: true };
    }
  }
  return { video: { videoId, poster: bool(form, `siteVideos.${key}.removePoster`) ? "" : cur[key].poster }, failed: false };
}

export async function saveSettings(form: FormData) {
  const me = await requireStaff("settings");
  const cur = await getSettings();
  const [mentorVideo, callVideo] = await Promise.all([siteVideoFrom(form, "mentor", cur.siteVideos), siteVideoFrom(form, "call", cur.siteVideos)]);
  const features = Object.fromEntries(Object.keys(cur.features).map((k) => [k, bool(form, `features.${k}`)])) as Settings["features"];
  const xp = Object.fromEntries(Object.keys(cur.xp).map((k) => [k, int(form, `xp.${k}`, cur.xp[k as keyof Settings["xp"]])])) as Settings["xp"];
  const marking = Object.fromEntries(Object.keys(cur.marking).map((k) => [k, num(form, `marking.${k}`, cur.marking[k as keyof Settings["marking"]])])) as Settings["marking"];
  await Promise.all([
    saveSetting("siteVideos", { mentor: mentorVideo.video, call: callVideo.video }),
    saveSetting("siteName", str(form, "siteName") || cur.siteName),
    saveSetting("tagline", str(form, "tagline")),
    saveSetting("supportEmail", str(form, "supportEmail")),
    saveSetting("whatsappNumber", str(form, "whatsappNumber").replace(/\D/g, "")),
    saveSetting("mentorName", str(form, "mentorName")),
    saveSetting("mentorshipPrice", int(form, "mentorshipPrice", cur.mentorshipPrice)),
    saveSetting("mentorshipTitle", str(form, "mentorshipTitle")),
    saveSetting("mentorshipBlurb", str(form, "mentorshipBlurb")),
    saveSetting("calendlyUrl", /^https:\/\/calendly\.com\/[\w./-]+$/.test(str(form, "calendlyUrl")) ? str(form, "calendlyUrl") : ""),
    saveMentorPrivate({ whatsapp: str(form, "mentorWhatsapp").replace(/\D/g, "") }),
    saveSetting("gstPercent", num(form, "gstPercent")),
    saveSetting("features", features),
    saveSetting("xp", xp),
    saveSetting("marking", marking),
    saveSetting("chatbot", { ...cur.chatbot, name: str(form, "chatbot.name") || "MathMate", greeting: str(form, "chatbot.greeting"), model: str(form, "chatbot.model") || cur.chatbot.model }),
  ]);
  const flipped = (Object.keys(features) as (keyof Settings["features"])[]).filter((k) => features[k] !== cur.features[k]).map((k) => `${k} ${features[k] ? "on" : "off"}`);
  await audit(me, "settings.update", `Saved settings${flipped.length ? `: ${flipped.join(", ")}` : ""}`, { entity: "settings" });
  refreshSite();
  redirect(mentorVideo.failed || callVideo.failed ? "/admin/settings?error=thumbnail" : "/admin/settings?saved=1");
}

// Admin → Home page: section switches, the header call button, the featured coupon and the home
// copy. Saved as one "home" setting; live as soon as it's saved.
export async function saveHomeContent(form: FormData) {
  const me = await requireStaff("banners");
  const cur = (await getSettings()).home;
  const flags = <T extends Record<string, boolean>>(prefix: string, obj: T) => Object.fromEntries(Object.keys(obj).map((k) => [k, bool(form, `${prefix}.${k}`)])) as T;
  const text = (k: keyof Settings["home"], max = 600) => str(form, k).slice(0, max) || (cur[k] as string);
  const faqs: Settings["home"]["faqs"] = [];
  for (let i = 0; i < 12; i++) {
    const q = str(form, `faq.${i}.q`).slice(0, 200);
    const a = String(form.get(`faq.${i}.a`) ?? "").replace(/\r/g, "").trim().slice(0, 1500);
    if (q && a) faqs.push({ q, a });
  }
  const home: Settings["home"] = {
    sections: flags("sections", cur.sections),
    bookCallInHeader: bool(form, "bookCallInHeader"),
    callPreticked: bool(form, "callPreticked"),
    featuredCoupon: str(form, "featuredCoupon").toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 40),
    mentorTitle: text("mentorTitle", 120),
    mentorBio: text("mentorBio", 800),
    problemEyebrow: text("problemEyebrow", 40),
    problemTitle: text("problemTitle", 120),
    problemLead: str(form, "problemLead").slice(0, 300),
    coachingName: text("coachingName", 60),
    coachingPrice: Math.max(1, int(form, "coachingPrice", cur.coachingPrice)),
    coachingNote: str(form, "coachingNote").slice(0, 200),
    problemConclusion: text("problemConclusion", 200),
    howTitle: text("howTitle", 120),
    howLead: str(form, "howLead").slice(0, 300),
    adTitle: text("adTitle", 120),
    adSubtitle: text("adSubtitle", 300),
    compareKicker: str(form, "compareKicker").slice(0, 60),
    compareTitle: text("compareTitle", 120),
    compareColumns: flags("compareColumns", cur.compareColumns),
    compareRows: flags("compareRows", cur.compareRows),
    faqs: faqs.length ? faqs : cur.faqs,
  };
  await saveSetting("home", home);
  const hidden = Object.entries(home.sections).filter(([, on]) => !on).map(([k]) => k);
  await audit(me, "settings.update", `Saved the home page${hidden.length ? ` (hidden: ${hidden.join(", ")})` : ""}`, { entity: "settings" });
  refreshSite();
  redirect("/admin/home?saved=1");
}

const LEAD_STATUSES = ["NEW", "CONTACTED", "INTERESTED", "CONVERTED", "NOT_INTERESTED"] as const;

// Admin → Leads: status and call notes for one enquiry.
export async function updateLead(id: string, form: FormData) {
  const me = await requireStaff("leads");
  const status = str(form, "status") as (typeof LEAD_STATUSES)[number];
  if (!LEAD_STATUSES.includes(status)) return;
  const cur = await db.lead.findUnique({ where: { id }, select: { status: true, contactedAt: true, name: true } });
  if (!cur) return;
  await db.lead.update({
    where: { id },
    data: { status, notes: String(form.get("notes") ?? "").slice(0, 2000), ...(status !== "NEW" && !cur.contactedAt ? { contactedAt: new Date() } : {}) },
  });
  if (status !== cur.status) await audit(me, "lead.update", `Lead ${cur.name}: ${cur.status} → ${status}`, { entity: "lead", id });
  revalidatePath("/admin/leads");
}

// Admin → Leads: the /enquiry page's switch and wording.
export async function saveEnquirySettings(form: FormData) {
  const me = await requireStaff("leads");
  const cur = (await getSettings()).enquiry;
  const t = (k: keyof Settings["enquiry"], max: number) => str(form, k).slice(0, max) || (cur[k] as string);
  await saveSetting("enquiry", { enabled: bool(form, "enabled"), eyebrow: t("eyebrow", 40), title: t("title", 120), subtitle: t("subtitle", 300), promise: t("promise", 80) });
  await audit(me, "settings.update", `Saved the enquiry page (${bool(form, "enabled") ? "on" : "off"})`, { entity: "settings" });
  refreshSite();
  redirect("/admin/leads?saved=1");
}

// Admin → MathMate chatbot: one button to take the chat bubble off the website (or bring it back).
export async function setChatbotOn(on: boolean) {
  const me = await requireStaff("flexcare");
  const cur = await getSettings();
  await saveSetting("features", { ...cur.features, chatbot: on });
  await audit(me, "settings.update", `MathMate chatbot ${on ? "shown on" : "hidden from"} the website`, { entity: "settings" });
  refreshSite();
  revalidatePath("/admin/flexcare");
}

// Admin → Leads: subscribe the Facebook Page(s) to the app so Instant Form leads reach /api/meta/leads.
export async function fetchMissedMetaLeads() {
  const me = await requireStaff("leads");
  const { syncMetaLeads, describeMetaToken } = await import("@/lib/meta-leads");
  const r = await syncMetaLeads();
  if (r.error) r.error = `${r.error}||${await describeMetaToken()}`;
  await audit(me, "settings.update", `Fetched missed Meta leads: ${r.added} added of ${r.seen}${r.error ? ` (${r.error})` : ""}`, { entity: "settings" });
  redirect(`/admin/leads?${new URLSearchParams({ meta: r.error ? `error:${r.error}` : `sync:${r.added}:${r.seen}` })}`);
}

export async function connectMetaPages() {
  const me = await requireStaff("leads");
  const { metaPageLinks, describeMetaToken } = await import("@/lib/meta-leads");
  const r = await metaPageLinks(true);
  if (r.error || r.pages.some((p) => !p.linked)) r.error = `${r.error ?? r.pages.map((p) => `${p.name}: ${p.error ?? "not linked"}`).join("; ")}||${await describeMetaToken()}`;
  await audit(me, "settings.update", `Connected Facebook Page lead forms: ${r.pages.map((p) => `${p.name} ${p.linked ? "linked" : "not linked"}`).join(", ") || r.error}`, { entity: "settings" });
  const q = new URLSearchParams({ meta: r.error ? `error:${r.error}` : r.pages.map((p) => `${p.linked ? "ok" : "no"}:${p.name}${p.error ? ` (${p.error})` : ""}`).join("|") });
  redirect(`/admin/leads?${q}`);
}
