"use client";
import { useActionState, useRef, useState } from "react";
import { UploadCloud } from "lucide-react";
import { createSocialPosts } from "@/app/admin/social/actions";

type Result = { error: string } | { ok: true; count: number } | undefined;
const MAX = 250 * 1024 * 1024;

// New post: upload a reel and write the copy. It's saved as a draft; publishing is a separate step.
// `direct` = Vercel Blob is set up, so the browser uploads straight to it (no 4.5 MB limit).
export function SocialComposer({ direct, youtube, instagram }: { direct: boolean; youtube: boolean; instagram: boolean }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [pct, setPct] = useState<number | null>(null);
  const [caption, setCaption] = useState("");
  const [state, action, pending] = useActionState<Result, FormData>(async (prev, form) => {
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) return { error: "Choose a video to upload." };
    if (file.size > MAX) return { error: "The video is larger than 250 MB." };
    if (!["video/mp4", "video/quicktime"].includes(file.type)) return { error: "Upload an MP4 or MOV video." };
    if (direct) {
      try {
        const { upload } = await import("@vercel/blob/client");
        const key = `social/${crypto.randomUUID()}.${file.type === "video/quicktime" ? "mov" : "mp4"}`;
        setPct(0);
        await upload(key, file, { access: "private", handleUploadUrl: "/api/admin/blob-upload", contentType: file.type, multipart: file.size > 8 * 1024 * 1024, onUploadProgress: ({ percentage }) => setPct(Math.round(percentage)) });
        setPct(null);
        form.delete("file");
        form.set("mediaKey", key);
        form.set("mediaType", file.type);
      } catch (e) {
        setPct(null);
        return { error: (e as Error).message || "Upload failed" };
      }
    }
    const r = await createSocialPosts(prev, form);
    if (r && "ok" in r) { formRef.current?.reset(); setCaption(""); }
    return r;
  }, undefined);

  const tags = (caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;
  return (
    <form ref={formRef} action={action} className="space-y-4">
      <label className="flex cursor-pointer items-center gap-3 rounded-xl border-2 border-dashed border-border p-4 text-sm hover:border-brand">
        <UploadCloud className="size-6 text-brand" />
        <span>Reel or video · MP4 or MOV · up to 250 MB<span className="block text-xs text-muted">Instagram Reels: 9:16, 3–90 seconds. YouTube Shorts: vertical, up to 3 minutes.</span></span>
        <input type="file" name="file" accept="video/mp4,video/quicktime" required className="ml-auto max-w-[200px] text-xs" />
      </label>
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className="mb-1 font-semibold">Post to</legend>
        <label className="flex items-center gap-2"><input type="checkbox" name="platform" value="YOUTUBE" defaultChecked={youtube} /> YouTube{!youtube && <span className="text-xs text-muted">(not connected)</span>}</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="platform" value="INSTAGRAM" defaultChecked={instagram} /> Instagram{!instagram && <span className="text-xs text-muted">(not connected)</span>}</label>
      </fieldset>
      <label className="block text-sm"><span className="font-semibold">YouTube title</span>
        <input name="title" maxLength={100} placeholder="e.g. JEE PYQ in 30 seconds: Limits trick #Shorts" className="input mt-1" />
      </label>
      <label className="block text-sm"><span className="font-semibold">Caption / description</span>
        <textarea name="caption" rows={5} maxLength={2200} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder={"Hook line…\n\nWatch the full chapter: mathflex.in/chapter/limits?utm_source=instagram&utm_medium=reel&utm_campaign=limits\n\n#JEE #JEEMains #Maths"} className="input mt-1" />
        <span className={`mt-1 block text-xs ${tags > 30 || caption.length > 2200 ? "text-bad" : "text-muted"}`}>{caption.length}/2200 characters · {tags}/30 hashtags (Instagram limits)</span>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm"><span className="font-semibold">YouTube visibility</span>
          <select name="privacy" defaultValue="public" className="input mt-1">
            <option value="public">Public</option>
            <option value="unlisted">Unlisted</option>
            <option value="private">Private</option>
          </select>
        </label>
        <label className="block text-sm"><span className="font-semibold">Note for the reviewer (optional)</span>
          <input name="note" maxLength={1000} className="input mt-1" />
        </label>
      </div>
      <button disabled={pending} className="btn btn-primary !py-2 text-sm">{pct !== null ? `Uploading… ${pct}%` : pending ? "Saving…" : "Save as draft"}</button>
      {state && "error" in state && <p role="alert" className="text-sm text-bad">{state.error}</p>}
      {state && "ok" in state && <p className="text-sm text-ok">Saved {state.count === 1 ? "a draft" : `${state.count} drafts`}. Review it below, then publish or schedule.</p>}
    </form>
  );
}
