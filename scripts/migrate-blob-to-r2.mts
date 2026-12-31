// One-time copy of every uploaded file from Vercel Blob to Cloudflare R2, keeping the same keys, so
// every "/api/files/<key>" URL already in the database keeps working. Safe to re-run: files already
// in R2 are skipped. Works only while the Blob store can be read (not while it is suspended).
//
//   npx vercel env pull .env.migrate --environment production   # needs BLOB_READ_WRITE_TOKEN + R2_*
//   npx tsx --env-file=.env.migrate scripts/migrate-blob-to-r2.mts --dry-run
//   npx tsx --env-file=.env.migrate scripts/migrate-blob-to-r2.mts
//   rm .env.migrate
import { list, get } from "@vercel/blob";
import { AwsClient } from "aws4fetch";

const need = ["BLOB_READ_WRITE_TOKEN", "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"];
const missing = need.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`Missing env: ${missing.join(", ")}`);
  process.exit(1);
}
const dry = process.argv.includes("--dry-run");
const r2 = new AwsClient({ accessKeyId: process.env.R2_ACCESS_KEY_ID!, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!, service: "s3", region: "auto" });
const url = (key: string) => `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${process.env.R2_BUCKET}/${key.split("/").map(encodeURIComponent).join("/")}`;

const TYPES: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", txt: "text/plain", md: "text/markdown" };

let cursor: string | undefined;
let copied = 0, skipped = 0, failed = 0;
do {
  const page = await list({ cursor, limit: 500 });
  for (const b of page.blobs) {
    const key = b.pathname;
    if (!/^(resources|images)\/[^/]+$/.test(key)) { skipped++; continue; }
    if ((await r2.fetch(url(key), { method: "HEAD" })).ok) { skipped++; continue; }
    if (dry) { console.log("would copy", key, `${(b.size / 1e6).toFixed(1)} MB`); copied++; continue; }
    try {
      const res = await get(key, { access: "private" });
      if (!res || res.statusCode !== 200) throw new Error(`Blob read ${res?.statusCode}`);
      const body = Buffer.from(await new Response(res.stream).arrayBuffer());
      const put = await r2.fetch(url(key), { method: "PUT", body, headers: { "Content-Type": TYPES[key.split(".").pop()!.toLowerCase()] ?? "application/octet-stream" } });
      if (!put.ok) throw new Error(`R2 write ${put.status}`);
      copied++;
      console.log("copied", key);
    } catch (e) {
      failed++;
      console.error("FAILED", key, (e as Error).message);
    }
  }
  cursor = page.hasMore ? page.cursor : undefined;
} while (cursor);

console.log(`${dry ? "Dry run: " : ""}${copied} to copy${dry ? "" : "/copied"}, ${skipped} already in R2 or skipped, ${failed} failed`);
