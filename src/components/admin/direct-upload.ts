"use client";

// Sends a file from the admin's browser straight to storage (R2 via a signed link, or Vercel Blob),
// so big PDFs skip Vercel's 4.5 MB request limit. The server only ever gets the key back.
export async function uploadDirect(key: string, file: File, contentType: string, onProgress: (pct: number) => void) {
  const res = await fetch("/api/admin/upload-url", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key }) });
  const info = (await res.json().catch(() => ({}))) as { provider?: string; url?: string; error?: string };
  if (!res.ok) throw new Error(info.error || "Couldn't start the upload.");

  if (info.provider === "r2" && info.url) {
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", info.url!);
      xhr.setRequestHeader("Content-Type", contentType);
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
      xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (${xhr.status}). Check the R2 bucket's CORS rule.`)));
      xhr.onerror = () => reject(new Error("Upload failed. Check your connection, or the R2 bucket's CORS rule."));
      xhr.send(file);
    });
    return;
  }

  const { upload } = await import("@vercel/blob/client");
  await upload(key, file, {
    access: "private",
    handleUploadUrl: "/api/admin/blob-upload",
    contentType,
    multipart: file.size > 8 * 1024 * 1024,
    onUploadProgress: ({ percentage }) => onProgress(Math.round(percentage)),
  });
}
