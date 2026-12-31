import "server-only";
import { mkdir, writeFile, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { AwsClient } from "aws4fetch";
import { del, get, put, issueSignedToken, presignUrl } from "@vercel/blob";

// File storage for PDFs, mind maps and poster images.
//
// - Cloudflare R2 (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET set): the main
//   store. Private bucket, free downloads; big uploads and PDF downloads use short-lived signed links.
// - Vercel Blob (BLOB_READ_WRITE_TOKEN): the old store. Still read as a fallback for files that
//   haven't been copied to R2 yet (scripts/migrate-blob-to-r2.mts), and used for writes if R2 isn't set.
// - Locally (neither set): ./storage on disk.
//
// Either way the app only ever stores "/api/files/<key>" URLs, and that route checks access before
// handing out the file, so paid notes can't be hot-linked. Moving stores never changes a URL.

const ROOT = path.join(process.cwd(), "storage");

export const r2Enabled = () => !!(process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_BUCKET);
export const blobEnabled = () => !!process.env.BLOB_READ_WRITE_TOKEN;
export type Provider = "r2" | "blob" | "disk";
export const provider = (): Provider => (r2Enabled() ? "r2" : blobEnabled() ? "blob" : "disk");
// Can the admin's browser upload straight to storage (skipping Vercel's 4.5 MB request limit)?
export const directUploads = () => provider() !== "disk";

export type Folder = "resources" | "images";

export function newKey(folder: Folder, filename: string) {
  const ext = path.extname(filename).toLowerCase().replace(/[^.a-z0-9]/g, "") || ".bin";
  return `${folder}/${randomUUID()}${ext}`;
}

export const urlForKey = (key: string) => `/api/files/${key}`;

export function safeKey(key: string) {
  const k = path.posix.normalize(key).replace(/^(\.\.(\/|$))+/, "");
  if (!/^(resources|images)\/[^/]+$/.test(k)) throw new Error("bad key");
  return k;
}

// ---- R2 (S3 API, signed with aws4fetch) ------------------------------------------------------------
let client: AwsClient | null = null;
const r2 = () => (client ??= new AwsClient({ accessKeyId: process.env.R2_ACCESS_KEY_ID!, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!, service: "s3", region: "auto" }));
const r2Url = (key: string) => `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${process.env.R2_BUCKET}/${key.split("/").map(encodeURIComponent).join("/")}`;

async function r2Presign(key: string, method: "GET" | "PUT", ttlSeconds: number) {
  const url = new URL(r2Url(key));
  url.searchParams.set("X-Amz-Expires", String(ttlSeconds));
  const signed = await r2().sign(new Request(url, { method }), { aws: { signQuery: true } });
  return signed.url;
}

async function r2Exists(key: string) {
  const res = await r2().fetch(r2Url(key), { method: "HEAD" });
  return res.ok;
}

// ---- Public API ----------------------------------------------------------------------------------
export async function saveFile(file: File, folder: Folder) {
  const key = newKey(folder, file.name);
  const mimeType = file.type || "application/octet-stream";
  const p = provider();
  if (p === "r2") {
    const res = await r2().fetch(r2Url(key), { method: "PUT", body: Buffer.from(await file.arrayBuffer()), headers: { "Content-Type": mimeType } });
    if (!res.ok) throw new Error(`R2 upload failed (${res.status})`);
  } else if (p === "blob") {
    await put(key, file, { access: "private", contentType: mimeType, addRandomSuffix: false });
  } else {
    const full = path.join(ROOT, key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, Buffer.from(await file.arrayBuffer()));
  }
  return { key, url: urlForKey(key), size: file.size, mimeType };
}

async function readFromBlob(k: string) {
  const res = await get(k, { access: "private" });
  if (!res || res.statusCode !== 200) throw new Error("not found");
  return Buffer.from(await new Response(res.stream).arrayBuffer());
}

export async function readStoredFile(key: string): Promise<Buffer> {
  const k = safeKey(key);
  const p = provider();
  if (p === "r2") {
    const res = await r2().fetch(r2Url(k));
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    if (res.status !== 404) throw new Error(`R2 read failed (${res.status})`);
    if (blobEnabled()) return readFromBlob(k); // not copied over yet
    throw new Error("not found");
  }
  if (p === "blob") return readFromBlob(k);
  return readFile(path.join(ROOT, k));
}

// Short-lived link straight to storage, so large PDFs don't pass through (and aren't limited by)
// the serverless function. Returns null for local disk.
export async function signedDownloadUrl(key: string, ttlSeconds = 600) {
  const k = safeKey(key);
  const p = provider();
  if (p === "r2" && (!blobEnabled() || (await r2Exists(k)))) return r2Presign(k, "GET", ttlSeconds);
  if (!blobEnabled()) return null;
  const validUntil = Date.now() + ttlSeconds * 1000;
  const token = await issueSignedToken({ pathname: k, operations: ["get"], validUntil });
  const { presignedUrl } = await presignUrl(token, { operation: "get", pathname: k, access: "private", validUntil });
  return presignedUrl;
}

// A signed PUT link the admin's browser uploads to directly (R2 only; Blob uses its own client flow).
export async function signedUploadUrl(key: string, ttlSeconds = 900) {
  return r2Presign(safeKey(key), "PUT", ttlSeconds);
}

export function keyFromUrl(url: string) {
  return url.startsWith("/api/files/") ? url.slice("/api/files/".length) : null;
}

export async function deleteStoredFile(key: string) {
  const k = safeKey(key);
  const p = provider();
  if (p === "r2") {
    const res = await r2().fetch(r2Url(k), { method: "DELETE" });
    if (!res.ok && res.status !== 404) throw new Error(`R2 delete failed (${res.status})`);
    if (blobEnabled()) await del(k).catch(() => {});
  } else if (p === "blob") await del(k);
  else await rm(path.join(ROOT, k), { force: true });
}
