"use client";
import Image, { type ImageLoader } from "next/image";
import { cx } from "./ui";

// Uploaded thumbnails are resized by our own file route (/api/files/...?w=), not Vercel's image
// service: its free monthly quota ran out and every new thumbnail then failed with 402.
const WIDTHS = [128, 256, 384, 640, 828, 1080, 1200, 1920];
const loader: ImageLoader = ({ src, width }) => {
  if (!src.startsWith("/api/files/images/")) return src;
  const w = WIDTHS.find((x) => x >= width) ?? WIDTHS[WIDTHS.length - 1];
  return `${src}?w=${w}`;
};

// The thumbnail uploaded for a chapter or part, filling its poster. The poster must be positioned.
export function PosterImage({ src, sizes, className }: { src: string; sizes: string; className?: string }) {
  return <Image src={src} alt="" fill sizes={sizes} loader={loader} className={cx("object-cover", className)} />;
}
