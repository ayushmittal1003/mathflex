import Link from "next/link";
import { ArenaTrack } from "./ArenaTrack";

const TABS = [
  { href: "/arena", label: "Games", key: "games" },
  { href: "/arena/daily", label: "Daily", key: "daily" },
  { href: "/arena/leaderboard", label: "Leaderboard", key: "board" },
  { href: "/arena/me", label: "My stats", key: "me" },
] as const;

// The Brain Arena surface inside the site shell, with its own small tab bar.
export function ArenaFrame({ active, children }: { active: (typeof TABS)[number]["key"] | null; children: React.ReactNode }) {
  return (
    <div className="pt-[86px]">
    <div className="arena arena-grid min-h-dvh pb-16 pt-1">
      <ArenaTrack />
      <div className="mx-auto w-[min(1120px,calc(100%-32px))]">
        <nav aria-label="Brain Arena" className="mt-4 flex gap-1 overflow-x-auto rounded-xl border border-(--a-line) bg-(--a-panel)/80 p-1 backdrop-blur [scrollbar-width:none]">
          {TABS.map((t) => (
            <Link key={t.key} href={t.href} aria-current={active === t.key ? "page" : undefined} className={`flex min-h-10 flex-1 items-center justify-center whitespace-nowrap rounded-lg px-3 text-[14px] font-bold transition ${active === t.key ? "bg-(--a-panel-2) text-(--a-text) shadow-[inset_0_0_0_1px_var(--a-line)]" : "text-(--a-muted) hover:text-(--a-text)"}`}>
              {t.label}
            </Link>
          ))}
        </nav>
        {children}
      </div>
    </div>
    </div>
  );
}
