"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, Bookmark, Check, CheckCircle2, ListVideo, Play, Search, X } from "lucide-react";
import { CURATED_PW_STUDY_GROUPS, type StudySubjectId } from "@/lib/curated-study-courses";
import { getLocalDateKey } from "@/lib/daily-goal";
import { preloadImageAsset } from "@/lib/reaction-media";
import { cn } from "@/lib/utils";
import type {
  SavedStudyVideoRecord,
  StudyPlaylistDetails,
  StudyVideoItem,
  StudyVideoType,
} from "@/types/videos";

type LearnFilterTab = "all" | "oneshot" | "playlist" | "saved";

interface ActivePlayerState {
  item: StudyVideoItem;
  videoId: string;
  videoTitle: string;
  playlist: StudyPlaylistDetails | null;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        elementId: string,
        options: {
          events?: {
            onStateChange?: (event: { data: number }) => void;
          };
        }
      ) => {
        getCurrentTime?: () => number;
        getDuration?: () => number;
        destroy?: () => void;
      };
      PlayerState?: {
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

export function LearnView() {
  const [query, setQuery] = useState("");
  const [hasSearched, setHasSearched] = useState(false);
  const [activeTab, setActiveTab] = useState<LearnFilterTab>("all");
  const [activeSubject, setActiveSubject] = useState<"all" | StudySubjectId>("all");
  const [results, setResults] = useState<StudyVideoItem[]>([]);
  const [savedMap, setSavedMap] = useState<Record<string, SavedStudyVideoRecord>>({});
  const [loadingSearch, setLoadingSearch] = useState(false);
  const [loadingPlaylist, setLoadingPlaylist] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [activePlayer, setActivePlayer] = useState<ActivePlayerState | null>(null);

  const ytPlayerRef = useRef<InstanceType<NonNullable<typeof window.YT>["Player"]> | null>(null);

  const upsertSavedRecord = useCallback((record: SavedStudyVideoRecord) => {
    setSavedMap((prev) => ({
      ...prev,
      [record.item_id]: record,
    }));
  }, []);

  const runSearch = useCallback(async (searchText: string, filter: LearnFilterTab = "all") => {
    if (filter === "saved") return;
    const trimmed = searchText.trim();
    if (!trimmed) return;
    setHasSearched(true);
    setLoadingSearch(true);
    setSearchError(null);
    const typeParam = filter === "oneshot" || filter === "playlist" ? filter : "all";
    try {
      const res = await fetch(
        `/api/videos/search?q=${encodeURIComponent(trimmed)}&type=${typeParam}`,
        { cache: "no-store" }
      );
      const data = (await res.json().catch(() => ({}))) as {
        items?: StudyVideoItem[];
        detail?: string;
      };
      if (!res.ok) {
        setResults([]);
        setSearchError(data.detail || "Unable to load study videos right now.");
        return;
      }
      setResults(Array.isArray(data.items) ? data.items : []);
    } catch {
      setResults([]);
      setSearchError("Unable to reach study video search.");
    } finally {
      setLoadingSearch(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void preloadImageAsset("/animations/sadie-study-break.webp");
    fetch("/api/videos/saved", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { items?: SavedStudyVideoRecord[] } | null) => {
        if (!active || !data?.items) return;
        const map: Record<string, SavedStudyVideoRecord> = {};
        for (const item of data.items) {
          map[item.item_id] = item;
        }
        setSavedMap(map);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const sendTrackUpdate = useCallback(
    async (params: {
      item: StudyVideoItem;
      lastVideoId: string;
      lastVideoTitle: string;
      watchedSeconds?: number;
      progressPercent?: number;
      toggleCompletedVideoId?: string;
      markCompleted?: boolean;
    }) => {
      try {
        const res = await fetch("/api/videos/track", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            item_id: params.item.item_id,
            item_type: params.item.item_type,
            title: params.item.title,
            channel_title: params.item.channel_title,
            thumbnail_url: params.item.thumbnail_url,
            duration_label: params.item.duration_label,
            video_count: params.item.video_count,
            last_video_id: params.lastVideoId,
            last_video_title: params.lastVideoTitle,
            watched_seconds: params.watchedSeconds ?? 0,
            progress_percent: params.progressPercent ?? 0,
            toggle_completed_video_id: params.toggleCompletedVideoId,
            mark_completed: params.markCompleted,
            today_key: getLocalDateKey(),
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { item?: SavedStudyVideoRecord };
        if (data.item) {
          upsertSavedRecord(data.item);
        }
      } catch {
        // Ignore transient network errors during background progress sync
      }
    },
    [upsertSavedRecord]
  );

  // Sync live YouTube iframe watch progress automatically into DB
  useEffect(() => {
    if (!activePlayer) return;
    const { item, videoId, videoTitle } = activePlayer;

    const syncProgressFromPlayer = (forceComplete = false) => {
      const player = ytPlayerRef.current;
      const cur = Math.max(0, Math.floor(player?.getCurrentTime?.() ?? 0));
      const dur = Math.max(0, Math.floor(player?.getDuration?.() ?? 0));
      const pct = forceComplete ? 100 : dur > 0 ? Math.min(100, Math.round((cur / dur) * 100)) : 0;

      if (cur > 0 || forceComplete) {
        void sendTrackUpdate({
          item,
          lastVideoId: videoId,
          lastVideoTitle: videoTitle,
          watchedSeconds: cur,
          progressPercent: pct,
          ...(forceComplete ? { markCompleted: true } : {}),
        });
      }
    };

    const pollInterval = window.setInterval(() => {
      syncProgressFromPlayer(false);
    }, 10000);

    const attachYtApi = () => {
      if (!window.YT?.Player) return;
      try {
        ytPlayerRef.current?.destroy?.();
        ytPlayerRef.current = new window.YT.Player("rankup-yt-iframe", {
          events: {
            onStateChange: (ev) => {
              if (ev.data === 0) {
                syncProgressFromPlayer(true);
              } else if (ev.data === 2) {
                syncProgressFromPlayer(false);
              }
            },
          },
        });
      } catch {
        // Ignore IFrame API attach issues when third-party script is blocked
      }
    };

    if (window.YT?.Player) {
      attachYtApi();
    } else {
      window.onYouTubeIframeAPIReady = attachYtApi;
      if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
        const tag = document.createElement("script");
        tag.src = "https://www.youtube.com/iframe_api";
        tag.async = true;
        document.head.appendChild(tag);
      }
    }

    return () => {
      window.clearInterval(pollInterval);
      try {
        ytPlayerRef.current?.destroy?.();
      } catch {
        // Ignore cleanup errors
      }
      ytPlayerRef.current = null;
    };
  }, [activePlayer, sendTrackUpdate]);

  const handleToggleSave = async (item: StudyVideoItem) => {
    const currentlySaved = Boolean(savedMap[item.item_id]?.is_saved);
    const nextSaved = !currentlySaved;

    // Optimistic state update
    setSavedMap((prev) => {
      const existing = prev[item.item_id];
      return {
        ...prev,
        [item.item_id]: existing
          ? { ...existing, is_saved: nextSaved }
          : {
              ...item,
              completed_video_ids: [],
              last_video_id: null,
              last_video_title: null,
              watched_seconds: 0,
              progress_percent: 0,
              is_saved: nextSaved,
              updated_at: new Date().toISOString(),
            },
      };
    });

    try {
      const res = await fetch("/api/videos/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          item_id: item.item_id,
          item_type: item.item_type,
          title: item.title,
          channel_title: item.channel_title,
          thumbnail_url: item.thumbnail_url,
          duration_label: item.duration_label,
          video_count: item.video_count,
          is_saved: nextSaved,
          today_key: getLocalDateKey(),
        }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { item?: SavedStudyVideoRecord };
      if (data.item) {
        upsertSavedRecord(data.item);
      }
    } catch {
      // Keep UI responsive on transient save errors
    }
  };

  const handleOpenItem = async (item: StudyVideoItem) => {
    if (item.item_type === "video") {
      setActivePlayer({
        item,
        videoId: item.item_id,
        videoTitle: item.title,
        playlist: null,
      });
      void sendTrackUpdate({
        item,
        lastVideoId: item.item_id,
        lastVideoTitle: item.title,
      });
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    setLoadingPlaylist(true);
    setSearchError(null);
    try {
      const res = await fetch(
        `/api/videos/playlist?playlist_id=${encodeURIComponent(item.item_id)}`,
        { cache: "no-store" }
      );
      const data = (await res.json().catch(() => ({}))) as StudyPlaylistDetails & {
        detail?: string;
      };
      if (!res.ok || !Array.isArray(data.lessons) || data.lessons.length === 0) {
        setSearchError(data.detail || "No playable study videos found in this playlist.");
        return;
      }

      const tracked = savedMap[item.item_id];
      const resumed =
        tracked?.last_video_id && data.lessons.find((l) => l.video_id === tracked.last_video_id);
      const initialLesson = resumed || data.lessons[0];

      const enrichedItem: StudyVideoItem = {
        ...item,
        video_count: data.video_count || data.lessons.length,
        duration_label: `${data.video_count || data.lessons.length} videos`,
      };

      setActivePlayer({
        item: enrichedItem,
        videoId: initialLesson.video_id,
        videoTitle: initialLesson.title,
        playlist: data,
      });
      void sendTrackUpdate({
        item: enrichedItem,
        lastVideoId: initialLesson.video_id,
        lastVideoTitle: initialLesson.title,
      });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setSearchError("Unable to open playlist.");
    } finally {
      setLoadingPlaylist(false);
    }
  };

  const handleSelectPlaylistLesson = (
    item: StudyVideoItem,
    playlist: StudyPlaylistDetails,
    videoId: string,
    videoTitle: string
  ) => {
    setActivePlayer({
      item,
      videoId,
      videoTitle,
      playlist,
    });
    void sendTrackUpdate({
      item,
      lastVideoId: videoId,
      lastVideoTitle: videoTitle,
    });
  };

  const savedItemsList = useMemo(
    () =>
      Object.values(savedMap)
        .filter((item) => item.is_saved)
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
    [savedMap]
  );

  const displayedItems = useMemo(() => {
    if (activeTab === "saved") {
      return savedItemsList;
    }
    const sourceItems = hasSearched ? results : CURATED_PW_STUDY_GROUPS.flatMap((g) => g.items);
    if (activeTab === "oneshot") {
      return sourceItems.filter((r) => r.item_type === "video");
    }
    if (activeTab === "playlist") {
      return sourceItems.filter((r) => r.item_type === "playlist");
    }
    return sourceItems;
  }, [activeTab, hasSearched, results, savedItemsList]);

  const visibleCuratedGroups = useMemo(() => {
    if (activeSubject === "all") return CURATED_PW_STUDY_GROUPS;
    return CURATED_PW_STUDY_GROUPS.filter((g) => g.id === activeSubject);
  }, [activeSubject]);

  const showCuratedCatalog = !hasSearched && activeTab === "all";

  const renderStudyCard = (item: StudyVideoItem) => {
    const tracked = savedMap[item.item_id];
    const isSaved = Boolean(tracked?.is_saved);
    const pct = tracked?.progress_percent ?? 0;
    const isCurrentlyOpen = activePlayer?.item.item_id === item.item_id;

    return (
      <article
        key={`${item.item_type}-${item.item_id}`}
        data-testid={`learn-card-${item.item_id}`}
        className={cn(
          "overflow-hidden rounded-xl border bg-[#1b1f27] transition-colors",
          isCurrentlyOpen ? "border-[#2563eb]" : "border-[#252a34] hover:border-[#3c4353]"
        )}
      >
        <div className="flex gap-3 p-2.5">
          <button
            type="button"
            onClick={() => {
              void handleOpenItem(item);
            }}
            className="relative h-20 w-34 shrink-0 overflow-hidden rounded-lg bg-[#101216] text-left"
          >
            {item.thumbnail_url ? (
              <Image
                src={item.thumbnail_url}
                alt={item.title}
                width={320}
                height={180}
                unoptimized
                className="size-full object-cover"
              />
            ) : (
              <div className="flex size-full items-center justify-center text-zinc-500">
                <Play className="size-5" />
              </div>
            )}

            <span className="absolute right-1 bottom-1 inline-flex items-center gap-1 rounded bg-[#101216] px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
              {item.item_type === "playlist" && <ListVideo className="size-3" />}
              <span>
                {item.duration_label || (item.item_type === "playlist" ? "Playlist" : "Video")}
              </span>
            </span>
          </button>

          <div className="flex min-w-0 flex-1 flex-col justify-between">
            <div>
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void handleOpenItem(item);
                  }}
                  className="line-clamp-2 text-left text-xs leading-snug font-bold text-white hover:text-[#60a5fa]"
                >
                  {item.title}
                </button>

                <button
                  type="button"
                  data-testid={`learn-save-btn-${item.item_id}`}
                  aria-label={isSaved ? "Remove saved video" : "Save video"}
                  onClick={() => {
                    void handleToggleSave(item);
                  }}
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-lg border transition-colors",
                    isSaved
                      ? "border-[#eab308] bg-[#2a220c] text-[#facc15]"
                      : "border-[#2a303c] bg-[#16191f] text-zinc-300 hover:border-[#4b5563]"
                  )}
                >
                  <Bookmark className={cn("size-3.5", isSaved && "fill-current")} />
                </button>
              </div>

              <p className="mt-1 truncate text-[11px] font-medium text-zinc-400">
                {item.channel_title}
              </p>
            </div>

            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-semibold text-zinc-400 uppercase">
                {item.item_type === "playlist" ? `Playlist · ${item.video_count}` : "Video"}
              </span>

              {pct > 0 && (
                <span className="text-[10.5px] font-bold text-[#4ade80] tabular-nums">
                  {pct}% done
                </span>
              )}
            </div>
          </div>
        </div>

        {pct > 0 && (
          <div className="h-1 w-full bg-[#232832]">
            <div className="h-full bg-[#22c55e]" style={{ width: `${pct}%` }} />
          </div>
        )}
      </article>
    );
  };

  const activeSavedRecord = activePlayer ? savedMap[activePlayer.item.item_id] : undefined;
  const isActiveSaved = Boolean(activeSavedRecord?.is_saved);
  const completedVideoSet = useMemo(
    () => new Set(activeSavedRecord?.completed_video_ids ?? []),
    [activeSavedRecord]
  );
  const isCurrentVideoCompleted = activePlayer
    ? completedVideoSet.has(activePlayer.videoId)
    : false;
  const activeProgressPct = activeSavedRecord?.progress_percent ?? 0;

  return (
    <main
      data-testid="learn-page"
      className="flex min-h-screen w-full justify-center bg-[#121418] text-white"
    >
      <div className="flex min-h-screen w-full max-w-[460px] flex-col bg-[#16191f] pb-14">
        {/* Clean Solid Top Bar (Zero glow, zero gradients, zero glass) */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-[#252a34] bg-[#16191f] px-4 py-3">
          <Link
            href="/practice"
            aria-label="Back to practice"
            className="flex size-9 shrink-0 items-center justify-center rounded-full border border-[#2a303c] bg-[#1c2028] text-white transition-colors hover:border-[#4b5563]"
          >
            <ArrowLeft className="size-4.5" />
          </Link>

          <h1 className="text-[15px] font-bold tracking-tight text-white">Learning</h1>

          <button
            type="button"
            data-testid="learn-saved-header-btn"
            onClick={() => setActiveTab("saved")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
              activeTab === "saved"
                ? "border-white bg-white text-[#121418]"
                : "border-[#2a303c] bg-[#1c2028] text-zinc-200 hover:border-[#4b5563]"
            )}
          >
            <Bookmark className="size-3.5" />
            <span className="tabular-nums">Saved ({savedItemsList.length})</span>
          </button>
        </header>

        {/* Embedded In-Page Video Player & Progress Tracker */}
        {activePlayer && (
          <section
            aria-label="Embedded study video player"
            data-testid="learn-player-section"
            className="border-b border-[#252a34] bg-[#121418] pb-4"
          >
            <div className="relative aspect-video w-full bg-black">
              <iframe
                id="rankup-yt-iframe"
                key={activePlayer.videoId}
                src={`https://www.youtube.com/embed/${encodeURIComponent(activePlayer.videoId)}?enablejsapi=1&rel=0&modestbranding=1`}
                title={activePlayer.videoTitle}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="size-full border-0"
              />
            </div>

            <div className="px-4 pt-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <h2
                    data-testid="learn-player-title"
                    className="text-sm leading-snug font-bold text-white"
                  >
                    {activePlayer.videoTitle}
                  </h2>
                  <p className="mt-1 text-xs font-medium text-zinc-400">
                    {activePlayer.item.channel_title}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setActivePlayer(null)}
                  aria-label="Close video player"
                  className="flex size-8 shrink-0 items-center justify-center rounded-full border border-[#2a303c] bg-[#1c2028] text-zinc-300 hover:text-white"
                >
                  <X className="size-4" />
                </button>
              </div>

              {/* Action Row: Save + Completion + Progress Percentage */}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="learn-player-save-btn"
                  onClick={() => {
                    void handleToggleSave(activePlayer.item);
                  }}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
                    isActiveSaved
                      ? "border-[#eab308] bg-[#2a220c] text-[#facc15]"
                      : "border-[#2a303c] bg-[#1c2028] text-zinc-200 hover:border-[#4b5563]"
                  )}
                >
                  <Bookmark className={cn("size-3.5", isActiveSaved && "fill-current")} />
                  <span>{isActiveSaved ? "Saved" : "Save"}</span>
                </button>

                <button
                  type="button"
                  data-testid="learn-player-complete-btn"
                  onClick={() => {
                    void sendTrackUpdate({
                      item: activePlayer.item,
                      lastVideoId: activePlayer.videoId,
                      lastVideoTitle: activePlayer.videoTitle,
                      markCompleted: !isCurrentVideoCompleted,
                    });
                  }}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
                    isCurrentVideoCompleted
                      ? "border-[#16a34a] bg-[#11261a] text-[#4ade80]"
                      : "border-[#2a303c] bg-[#1c2028] text-zinc-200 hover:border-[#4b5563]"
                  )}
                >
                  <CheckCircle2 className="size-3.5" />
                  <span>{isCurrentVideoCompleted ? "Completed" : "Mark Complete"}</span>
                </button>

                <span
                  data-testid="learn-player-progress-label"
                  className="ml-auto text-xs font-bold text-zinc-300 tabular-nums"
                >
                  {activeProgressPct}% watched
                </span>
              </div>

              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#232832]">
                <div
                  className="h-full bg-[#22c55e] transition-[width] duration-300"
                  style={{ width: `${activeProgressPct}%` }}
                />
              </div>

              {/* Playlist Lessons Selector */}
              {activePlayer.playlist && (
                <div
                  data-testid="learn-playlist-lessons"
                  className="mt-4 rounded-xl border border-[#252a34] bg-[#16191f] p-3"
                >
                  <div className="flex items-center justify-between text-xs font-bold text-zinc-200">
                    <span>Playlist Lectures</span>
                    <span className="text-zinc-400 tabular-nums">
                      {completedVideoSet.size} / {activePlayer.playlist.lessons.length} done
                    </span>
                  </div>

                  <div className="mt-2.5 max-h-60 space-y-1.5 overflow-y-auto pr-1">
                    {activePlayer.playlist.lessons.map((lesson) => {
                      const isPlaying = activePlayer.videoId === lesson.video_id;
                      const isDone = completedVideoSet.has(lesson.video_id);

                      return (
                        <div
                          key={lesson.video_id}
                          className={cn(
                            "flex items-center gap-2 rounded-lg border px-2.5 py-2 transition-colors",
                            isPlaying
                              ? "border-[#2563eb] bg-[#172236]"
                              : "border-[#252a34] bg-[#1c2028] hover:border-[#3b4252]"
                          )}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              handleSelectPlaylistLesson(
                                activePlayer.item,
                                activePlayer.playlist!,
                                lesson.video_id,
                                lesson.title
                              )
                            }
                            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                          >
                            <span className="w-5 shrink-0 text-[11px] font-bold text-zinc-400 tabular-nums">
                              {String(lesson.position).padStart(2, "0")}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-white">
                                {lesson.title}
                              </p>
                              {lesson.duration_label && (
                                <p className="mt-0.5 text-[10.5px] text-zinc-400 tabular-nums">
                                  {lesson.duration_label}
                                </p>
                              )}
                            </div>
                          </button>

                          <button
                            type="button"
                            aria-label={`Mark lecture ${lesson.position} complete`}
                            onClick={() => {
                              void sendTrackUpdate({
                                item: activePlayer.item,
                                lastVideoId: lesson.video_id,
                                lastVideoTitle: lesson.title,
                                toggleCompletedVideoId: lesson.video_id,
                              });
                            }}
                            className={cn(
                              "flex size-6 shrink-0 items-center justify-center rounded-full border transition-colors",
                              isDone
                                ? "border-[#16a34a] bg-[#16a34a] text-white"
                                : "border-[#383f4e] bg-[#16191f] text-zinc-400 hover:border-zinc-300"
                            )}
                          >
                            <Check className="size-3.5 stroke-[2.5]" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Search Bar + Subject Filters / Results Filter Tabs */}
        <section className="px-4 pt-4">
          <form
            data-testid="learn-search-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (activeTab === "saved") {
                setActiveTab("all");
                void runSearch(query, "all");
              } else {
                void runSearch(query, activeTab);
              }
            }}
            className="flex items-center gap-2"
          >
            <div className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-xl border border-[#2a303c] bg-[#1c2028] px-3">
              <Search className="size-4 shrink-0 text-zinc-400" aria-hidden="true" />
              <input
                type="search"
                data-testid="learn-search-input"
                value={query}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setQuery(nextVal);
                  if (!nextVal.trim()) {
                    setHasSearched(false);
                    setSearchError(null);
                  }
                }}
                placeholder="Search chapter, one shot, or playlist"
                aria-label="Search study videos and playlists"
                className="w-full bg-transparent text-xs text-white placeholder:text-zinc-500 focus:outline-none"
              />
              {query.length > 0 && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setQuery("");
                    setHasSearched(false);
                    setSearchError(null);
                    setActiveTab("all");
                  }}
                  className="flex size-5 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:text-white"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            <button
              type="submit"
              data-testid="learn-search-submit"
              className="h-10 shrink-0 rounded-xl bg-[#2563eb] px-4 text-xs font-bold text-white transition-colors hover:bg-[#1d4ed8]"
            >
              Search
            </button>
          </form>

          {showCuratedCatalog ? (
            <div className="mt-3 grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "physics", label: "Physics" },
                  { id: "chemistry", label: "Chemistry" },
                  { id: "maths", label: "Maths" },
                ] as const
              ).map((subj) => (
                <button
                  key={subj.id}
                  type="button"
                  data-testid={`learn-subject-${subj.id}`}
                  onClick={() => setActiveSubject(subj.id)}
                  className={cn(
                    "rounded-lg border py-1.5 text-xs font-semibold transition-colors",
                    activeSubject === subj.id
                      ? "border-white bg-white text-[#121418]"
                      : "border-[#252a34] bg-[#1c2028] text-zinc-300 hover:border-[#4b5563]"
                  )}
                >
                  {subj.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "oneshot", label: "Oneshots" },
                  { id: "playlist", label: "Playlists" },
                  { id: "saved", label: "Saved" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`learn-tab-${tab.id}`}
                  onClick={() => {
                    setActiveTab(tab.id);
                    if (tab.id !== "saved" && hasSearched) {
                      void runSearch(query, tab.id);
                    }
                  }}
                  className={cn(
                    "rounded-lg border py-1.5 text-xs font-semibold transition-colors",
                    activeTab === tab.id
                      ? "border-white bg-white text-[#121418]"
                      : "border-[#252a34] bg-[#1c2028] text-zinc-300 hover:border-[#4b5563]"
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Curated PW PCM Catalog OR Search / Saved Results */}
        <section aria-label="Study videos and playlists" className="mt-4 flex-1 space-y-4 px-4">
          {searchError && (
            <div
              data-testid="learn-error-banner"
              className="rounded-xl border border-[#7f1d1d] bg-[#1f1416] px-3.5 py-2.5 text-xs font-medium text-[#fca5a5]"
            >
              {searchError}
            </div>
          )}

          {(loadingSearch && activeTab !== "saved") || loadingPlaylist ? (
            <div
              data-testid="learn-searching-animation"
              className="flex flex-col items-center justify-center py-6"
            >
              <Image
                src="/animations/sadie-study-break.webp"
                alt="Searching study resources"
                width={220}
                height={220}
                unoptimized
                className="aspect-square h-auto w-[196px] object-contain select-none"
              />
            </div>
          ) : showCuratedCatalog ? (
            visibleCuratedGroups.map((group) => (
              <div
                key={group.id}
                data-testid={`learn-curated-group-${group.id}`}
                className="space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-bold tracking-wide text-zinc-300 uppercase">
                    {group.label}
                  </h2>
                  <span className="text-[11px] font-semibold text-zinc-500">PW</span>
                </div>
                <div className="space-y-2.5">
                  {group.items.map((item) => renderStudyCard(item))}
                </div>
              </div>
            ))
          ) : displayedItems.length === 0 ? (
            <div className="rounded-xl border border-[#252a34] bg-[#1b1f27] p-5 text-center">
              <p className="text-xs font-semibold text-zinc-300">
                {activeTab === "saved" ? "No saved videos yet" : "No matching videos found"}
              </p>
            </div>
          ) : (
            <div className="space-y-3">{displayedItems.map((item) => renderStudyCard(item))}</div>
          )}
        </section>
      </div>
    </main>
  );
}

export type { StudyVideoType };
