import { getLocalDateKey } from "@/lib/daily-goal";
import type {
  DoubtQueueItem,
  DoubtQueueListResponse,
  DoubtQueueOrder,
  DoubtQueueSource,
  DoubtQueueStatus,
} from "@/types/doubts";

const DOUBT_QUEUE_EVENT = "rankup:doubt-queue-updated";

function emitDoubtQueueChange() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(DOUBT_QUEUE_EVENT));
  }
}

export function subscribeDoubtQueue(listener: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  window.addEventListener(DOUBT_QUEUE_EVENT, listener);
  return () => window.removeEventListener(DOUBT_QUEUE_EVENT, listener);
}

export interface FetchDoubtQueueParams {
  order?: DoubtQueueOrder;
  subject?: string;
  chapter?: string;
  topic?: string;
  source?: string;
  status?: string;
  solved?: "solved" | "unsolved";
  q?: string;
}

export async function fetchDoubtQueue(
  params: FetchDoubtQueueParams = {}
): Promise<DoubtQueueListResponse> {
  const qs = new URLSearchParams();
  if (params.order) qs.set("order", params.order);
  if (params.subject) qs.set("subject", params.subject);
  if (params.chapter) qs.set("chapter", params.chapter);
  if (params.topic) qs.set("topic", params.topic);
  if (params.source) qs.set("source", params.source);
  if (params.status) qs.set("status", params.status);
  if (params.solved) qs.set("solved", params.solved);
  if (params.q) qs.set("q", params.q);
  qs.set("today_key", getLocalDateKey());

  const res = await fetch(`/api/doubts?${qs.toString()}`, {
    method: "GET",
    cache: "no-store",
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { detail?: string };
    throw new Error(err.detail || "Failed to load doubt queue");
  }
  return (await res.json()) as DoubtQueueListResponse;
}

export async function addQuestionToDoubtQueue(payload: {
  questionId: string;
  source?: DoubtQueueSource;
  sourceLabel?: string;
  note?: string;
}): Promise<DoubtQueueItem> {
  const res = await fetch("/api/doubts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      question_id: payload.questionId,
      source: payload.source ?? "pyq",
      source_label: payload.sourceLabel ?? "",
      note: payload.note ?? "",
      today_key: getLocalDateKey(),
    }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { detail?: string };
    throw new Error(err.detail || "Failed to add question to doubt queue");
  }
  const data = (await res.json()) as { item: DoubtQueueItem };
  emitDoubtQueueChange();
  return data.item;
}

export async function updateDoubtQueueItem(
  questionId: string,
  payload: {
    status?: DoubtQueueStatus;
    note?: string;
    incrementSolve?: boolean;
    selectedAnswer?: string;
    isCorrect?: boolean;
  }
): Promise<DoubtQueueItem> {
  const res = await fetch(`/api/doubts/${encodeURIComponent(questionId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      status: payload.status,
      note: payload.note,
      increment_solve: payload.incrementSolve ?? false,
      selected_answer: payload.selectedAnswer,
      is_correct: payload.isCorrect,
      today_key: getLocalDateKey(),
    }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { detail?: string };
    throw new Error(err.detail || "Failed to update doubt item");
  }
  const data = (await res.json()) as { item: DoubtQueueItem };
  emitDoubtQueueChange();
  return data.item;
}

export async function removeDoubtQueueItem(questionId: string): Promise<void> {
  const res = await fetch(
    `/api/doubts/${encodeURIComponent(questionId)}?today_key=${encodeURIComponent(getLocalDateKey())}`,
    { method: "DELETE" }
  );
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { detail?: string };
    throw new Error(err.detail || "Failed to remove doubt item");
  }
  emitDoubtQueueChange();
}
