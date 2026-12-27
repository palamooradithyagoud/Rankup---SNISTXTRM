"use client";

import { useState } from "react";
import { ChevronRight, Lightbulb, Loader2, Sparkles, X } from "lucide-react";
import { fetchQuestionHints, type QuestionHintsResponse } from "@/lib/ai-hints";

export function AiHintPanel({ questionId }: { questionId: string }) {
  const [open, setOpen] = useState(false);
  const [cache, setCache] = useState<Record<string, QuestionHintsResponse>>({});
  const [revealedCountByQ, setRevealedCountByQ] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentData = cache[questionId];
  const hints = currentData?.hints ?? [];
  const revealedCount = revealedCountByQ[questionId] ?? 1;

  const handleOpenHints = async () => {
    setOpen(true);
    setError(null);
    if (cache[questionId]) {
      if (!revealedCountByQ[questionId]) {
        setRevealedCountByQ((prev) => ({ ...prev, [questionId]: 1 }));
      }
      return;
    }
    setLoading(true);
    try {
      const res = await fetchQuestionHints(questionId);
      setCache((prev) => ({ ...prev, [questionId]: res }));
      setRevealedCountByQ((prev) => ({ ...prev, [questionId]: 1 }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load hints");
    } finally {
      setLoading(false);
    }
  };

  const handleRevealNext = () => {
    setRevealedCountByQ((prev) => ({
      ...prev,
      [questionId]: Math.min(hints.length, (prev[questionId] ?? 1) + 1),
    }));
  };

  if (!open) {
    return (
      <div className="mt-3">
        <button
          type="button"
          onClick={() => void handleOpenHints()}
          data-testid="ai-hint-trigger"
          className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/20"
        >
          <Lightbulb className="size-3.5 text-amber-300" />
          <span>AI Hint</span>
        </button>
      </div>
    );
  }

  const visibleHints = hints.slice(0, revealedCount);
  const hasMore = revealedCount < hints.length;

  return (
    <div
      data-testid="ai-hint-panel"
      className="mt-3 rounded-2xl border border-amber-500/30 bg-[#171512] p-3.5 text-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-amber-300">
          <Sparkles className="size-3.5" />
          <span>
            AI Hint
            {hints.length > 0
              ? ` (${visibleHints.length}/${hints.length} • No Spoilers)`
              : " (No Spoilers)"}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close AI Hint"
          className="rounded-lg p-1 text-zinc-400 hover:text-white"
        >
          <X className="size-3.5" />
        </button>
      </div>

      <div className="mt-3 space-y-2">
        {loading ? (
          <div className="flex items-center gap-2 py-2 text-zinc-400">
            <Loader2 className="size-3.5 animate-spin text-amber-300" />
            <span>Generating adaptive hints...</span>
          </div>
        ) : error ? (
          <p className="text-red-300">{error}</p>
        ) : currentData?.status === "invalid_question" ? (
          <p className="text-zinc-300">
            AI hints are unavailable for this question because the question text is incomplete or corrupted.
          </p>
        ) : currentData?.status === "hints_unavailable" || (currentData && hints.length === 0) ? (
          <p className="text-zinc-300">
            AI hints are temporarily unavailable for this question. Please try again shortly.
          </p>
        ) : (
          <>
            {visibleHints.map((hintText, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-white/[0.07] bg-[#0B0C10] px-3 py-2.5"
              >
                <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300/90">
                  Hint {idx + 1}
                </p>
                <p className="mt-1 leading-relaxed text-zinc-100">{hintText}</p>
              </div>
            ))}

            {hasMore && (
              <button
                type="button"
                onClick={handleRevealNext}
                className="inline-flex items-center gap-1 rounded-xl border border-amber-500/35 bg-amber-500/15 px-3 py-1.5 text-[11px] font-semibold text-amber-200 transition-colors hover:bg-amber-500/25"
              >
                <span>Reveal Hint {revealedCount + 1}</span>
                <ChevronRight className="size-3.5" />
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
