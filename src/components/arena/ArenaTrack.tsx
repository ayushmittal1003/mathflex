"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { track } from "@/lib/track";

// Analytics: "brain_arena_opened" once per Brain Arena page view.
export function ArenaTrack() {
  const path = usePathname();
  useEffect(() => { track("brain_arena_opened", path); }, [path]);
  return null;
}
