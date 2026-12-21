import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/auth";
import { isAgentRequest } from "@/lib/agent-auth";
import { SOCIAL_KEY_RE, SOCIAL_MAX_BYTES } from "@/lib/social";

// Issues short-lived upload tokens so a browser (or the owner's Claude agent) can send large files
// straight to Vercel Blob (serverless requests are capped at ~4.5 MB):
// - resources/…  PDFs and images for notes (content editors)
// - social/…     videos for Admin → Social media (staff with "social", or the agents token)
export async function POST(request: Request) {
  const body = (await request.json()) as HandleUploadBody;
  const agent = isAgentRequest(request);
  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (pathname.startsWith("social/")) {
          if (!agent && !can((await getCurrentUser())?.role, "social")) throw new Error("Social media staff only");
          if (!SOCIAL_KEY_RE.test(pathname)) throw new Error("Bad path");
          return { allowedContentTypes: ["video/mp4", "video/quicktime"], maximumSizeInBytes: SOCIAL_MAX_BYTES, addRandomSuffix: false };
        }
        const user = await getCurrentUser();
        if (!can(user?.role, "content")) throw new Error("Content editors only");
        if (!/^resources\/[\w-]+\.(pdf|png|jpe?g|webp|docx|txt|md)$/.test(pathname)) throw new Error("Bad path");
        return {
          allowedContentTypes: ["application/pdf", "image/png", "image/jpeg", "image/webp", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/plain", "text/markdown"],
          maximumSizeInBytes: 30 * 1024 * 1024,
          addRandomSuffix: false,
        };
      },
      onUploadCompleted: async () => {},
    });
    return Response.json(result);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
