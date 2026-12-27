export interface QuestionHintsResponse {
  question_id: string;
  status?: "ok" | "invalid_question" | "hints_unavailable";
  reason?: string;
  hints: string[];
  total_hints: number;
  provider: string;
  cached: boolean;
}

export async function fetchQuestionHints(
  questionId: string
): Promise<QuestionHintsResponse> {
  const res = await fetch("/api/questions/hint", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      question_id: questionId,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as QuestionHintsResponse & {
    detail?: string;
  };
  if (!res.ok) {
    throw new Error(data.detail || "Unable to generate AI hints");
  }
  return data;
}
