"use client";

import Link from "next/link";
import { LayoutGrid, Plus, Search, Star, Target, Trophy } from "lucide-react";
import { CAPABILITIES_CATALOG } from "@/data/catalog";
import { cn } from "@/lib/utils";
import type { CapabilityCategory, CapabilityItem } from "@/types/landing";

const NOTCH_FILTERS: { key: CapabilityCategory; label: string; count: number }[] = [
  { key: "all", label: "All", count: 9 },
  { key: "mocks", label: "Mocks", count: 3 },
  { key: "tricks", label: "Trick Bits", count: 2 },
  { key: "rooms", label: "Study Rooms", count: 2 },
  { key: "ranks", label: "Leaderboard", count: 2 },
];

export interface NotchCardItem {
  id: string;
  title: string;
  snippet: string;
  category: Exclude<CapabilityCategory, "all">;
  tagLabel: string;
  metric: string;
  swatchHex: string;
  badgeColor: string;
  variant: 0 | 1 | 2 | 3 | 4;
}

export function buildNotchCards(category: CapabilityCategory, query: string): NotchCardItem[] {
  const q = query.trim().toLowerCase();

  const pool: CapabilityItem[] =
    category === "all"
      ? CAPABILITIES_CATALOG
      : [
          ...CAPABILITIES_CATALOG.filter((c) => c.category === category),
          ...CAPABILITIES_CATALOG.filter((c) => c.category !== category),
        ];

  const filtered = q
    ? CAPABILITIES_CATALOG.filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.summary.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          item.tags.some((tag) => tag.toLowerCase().includes(q))
      )
    : pool;

  const swatches = ["#D81B78", "#7C3AED", "#A855F7", "#e60099", "#6D28D9"];
  const badgeColors = [
    "from-[#ec4899] to-[#8b5cf6]",
    "from-[#38bdf8] to-[#2563eb]",
    "from-[#f43f5e] to-[#f97316]",
    "from-[#a855f7] to-[#6366f1]",
    "from-[#10b981] to-[#0ea5e9]",
  ];

  return filtered.slice(0, 5).map((item, idx) => ({
    id: item.id,
    title: item.title,
    snippet: item.summary,
    category: item.category,
    tagLabel: item.tags[0] ?? item.category,
    metric: item.latencyLabel,
    swatchHex: swatches[idx % swatches.length],
    badgeColor: badgeColors[idx % badgeColors.length],
    variant: (idx % 5) as 0 | 1 | 2 | 3 | 4,
  }));
}

interface ExplorePanelContentProps {
  notchSearch: string;
  onSearchChange: (val: string) => void;
  notchCategory: CapabilityCategory;
  onCategoryChange: (cat: CapabilityCategory) => void;
  notchCards: NotchCardItem[];
  onClose: () => void;
  tone?: "dark" | "light";
}

export function ExplorePanelContent({
  notchSearch,
  onSearchChange,
  notchCategory,
  onCategoryChange,
  notchCards,
  onClose,
  tone = "dark",
}: ExplorePanelContentProps) {
  const isLight = tone === "light";
  const utilityBtnClass = isLight
    ? "flex size-7 items-center justify-center rounded-full bg-zinc-100 text-zinc-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)] transition-colors hover:bg-zinc-200 hover:text-black"
    : "flex size-7 items-center justify-center rounded-full bg-[#1c1c1e] text-[#a1a1aa] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition-colors hover:bg-[#2c2c2e] hover:text-white";

  return (
    <div className="flex flex-col gap-3">
      {/* Sub-header: Seamless borderless Search... input + 3 elevated circular icons */}
      <div className="flex items-center justify-between gap-3">
        <label
          className={cn(
            "flex flex-1 items-center gap-2.5 py-1 text-[13px]",
            isLight ? "text-zinc-900" : "text-white/80"
          )}
        >
          <Search className={cn("size-4 shrink-0", isLight ? "text-zinc-400" : "text-[#6e6e73]")} />
          <input
            type="search"
            value={notchSearch}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search exams, mocks, or topics..."
            aria-label="Search exams and topics in quick explore"
            className={cn(
              "w-full bg-transparent text-[13px] outline-none",
              isLight
                ? "text-zinc-900 placeholder:text-zinc-400"
                : "text-white placeholder:text-[#6e6e73]"
            )}
          />
        </label>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onCategoryChange("all")}
            title="Featured exams"
            aria-label="Show featured items"
            className={utilityBtnClass}
          >
            <Star className="size-3.5 fill-current" />
          </button>
          <Link
            href="/#explore"
            onClick={onClose}
            title="All exams"
            aria-label="Jump to exams showcase"
            className={utilityBtnClass}
          >
            <LayoutGrid className="size-3.5" />
          </Link>
        </div>
      </div>

      {/* Filter Pills Row */}
      <div className="flex flex-wrap items-center gap-1.5">
        {NOTCH_FILTERS.map((filter) => {
          const active = notchCategory === filter.key;
          return (
            <button
              key={filter.key}
              type="button"
              onClick={() => onCategoryChange(filter.key)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors",
                active
                  ? isLight
                    ? "bg-black text-white shadow-xs"
                    : "bg-white text-black shadow-xs"
                  : isLight
                    ? "bg-zinc-100 text-zinc-700 hover:bg-zinc-200 hover:text-black"
                    : "bg-[#18181b] text-[#d4d4d8] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] hover:bg-[#27272a] hover:text-white"
              )}
            >
              <span>{filter.label}</span>
              <span
                className={cn(
                  "font-mono text-[11px]",
                  active
                    ? isLight
                      ? "text-white/60"
                      : "text-black/45"
                    : isLight
                      ? "text-zinc-500"
                      : "text-[#71717a]"
                )}
              >
                {filter.count}
              </span>
            </button>
          );
        })}
        <Link
          href="/#explore"
          onClick={onClose}
          aria-label="Jump to exams showcase"
          className={cn(
            "inline-flex size-6 items-center justify-center rounded-full transition-colors",
            isLight
              ? "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 hover:text-black"
              : "bg-[#18181b] text-[#a1a1aa] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] hover:bg-[#27272a] hover:text-white"
          )}
        >
          <Plus className="size-3.5" />
        </Link>
      </div>

      {/* 5 Tactile Multi-Layered Preview Cards */}
      {notchCards.length === 0 ? (
        <div
          className={cn(
            "flex h-[108px] items-center justify-center rounded-[14px] border border-dashed text-xs",
            isLight ? "border-zinc-200 text-zinc-500" : "border-white/15 text-white/55"
          )}
        >
          No matching exams or topics — try clearing your search.
        </div>
      ) : (
        <div className="grid grid-cols-5 gap-2.5">
          {notchCards.map((card) => {
            const cardHref = "/#explore";

            return (
              <Link
                key={card.id}
                href={cardHref}
                onClick={onClose}
                className={cn(
                  "group/card relative flex h-[108px] flex-col justify-between overflow-hidden rounded-[14px] ring-1 transition-transform duration-200 hover:-translate-y-0.5",
                  isLight
                    ? "shadow-[0_8px_20px_rgba(15,8,26,0.12)] ring-black/8"
                    : "shadow-[0_8px_20px_rgba(0,0,0,0.45)] ring-white/10"
                )}
              >
                {card.variant === 0 && (
                  <div className="relative flex flex-1 flex-col justify-center overflow-hidden bg-[radial-gradient(circle_at_30%_25%,#e11d8a_0%,#6d28d9_48%,#140a24_100%)] p-2.5">
                    <div
                      aria-hidden="true"
                      className="absolute -top-4 -right-4 size-24 rounded-full bg-white/10 blur-xl"
                    />
                    <div className="relative flex items-center gap-2">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-black/35 ring-1 ring-white/20 backdrop-blur-xs">
                        <Target className="size-4 text-white" />
                      </span>
                      <p className="line-clamp-2 text-[11px] leading-tight font-semibold text-white drop-shadow-xs">
                        {card.title}
                      </p>
                    </div>
                  </div>
                )}

                {card.variant === 1 && (
                  <div className="flex flex-1 flex-col justify-start bg-[#202024] p-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
                    <p className="line-clamp-3 text-[10.5px] leading-[1.35] font-medium text-white/90">
                      {card.snippet}
                    </p>
                  </div>
                )}

                {card.variant === 2 && (
                  <div className="relative flex flex-1 flex-col justify-center overflow-hidden bg-[#f4f2f8] p-2.5 text-[#140a24]">
                    <div
                      aria-hidden="true"
                      className="absolute -top-2 -right-3 w-24 -rotate-6 rounded-lg bg-[#140a24] p-1.5 shadow-lg ring-1 ring-black/15"
                    >
                      <div className="flex gap-1">
                        <span className="size-1 rounded-full bg-[#e11d8a]" />
                        <span className="size-1 rounded-full bg-[#a855f7]" />
                        <span className="size-1 rounded-full bg-white/40" />
                      </div>
                      <div className="mt-1.5 h-4 rounded bg-gradient-to-r from-[#d81b78] to-[#7c3aed]" />
                    </div>
                    <div className="relative z-10 mt-2 max-w-[82%]">
                      <div className="flex items-center gap-1">
                        <span className="size-2 rounded-[3px] bg-gradient-to-br from-[#e11d8a] to-[#7c3aed]" />
                        <span className="font-mono text-[8.5px] font-bold tracking-tight text-[#5b21b6]">
                          PRACTICE
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11px] leading-tight font-bold text-[#09070d]">
                        {card.title}
                      </p>
                    </div>
                  </div>
                )}

                {card.variant === 3 && (
                  <div
                    className="relative flex flex-1 flex-col justify-center p-2.5 text-white"
                    style={{
                      background: `radial-gradient(circle at 25% 18%, rgba(255,255,255,0.28), transparent 55%), ${card.swatchHex}`,
                    }}
                  >
                    <p className="relative z-10 line-clamp-2 text-[11px] leading-tight font-bold text-white drop-shadow-xs">
                      {card.title}
                    </p>
                  </div>
                )}

                {card.variant === 4 && (
                  <div className="flex flex-1 flex-col items-center justify-center gap-1 bg-white px-2 pb-5 text-black">
                    <Trophy className="size-5 stroke-[1.8] text-black/85 transition-transform duration-200 group-hover/card:scale-110" />
                    <p className="line-clamp-1 text-center text-[10px] font-bold text-zinc-900">
                      {card.title}
                    </p>
                  </div>
                )}

                <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-1.5 bg-gradient-to-t from-black/88 via-black/55 to-transparent px-2 pt-4 pb-1.5 text-[9.5px] text-white/85">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      className={cn(
                        "flex size-3.5 shrink-0 items-center justify-center rounded-[4px] bg-gradient-to-br shadow-xs ring-1 ring-white/25",
                        card.badgeColor
                      )}
                    >
                      <span className="size-1.5 rounded-full bg-white" />
                    </span>
                    <span className="truncate font-medium text-white/90">{card.tagLabel}</span>
                  </span>
                  <span className="shrink-0 font-mono text-[9px] text-white/65">{card.metric}</span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
