import { getLocalDateKey } from "@/lib/daily-goal";
import type {
  InviteDispatchResult,
  MockPaceMode,
  MockRoom,
  MockTestConfig,
  MockTestSession,
} from "@/types/mock-test";

/**
 * Legit JEE Main proportional timing engine:
 * - Standard: 75 Qs (3 subjects) -> 180 mins, 50 Qs (2 subjects) -> 120 mins,
 *   25 Qs (1 subject) -> 60 mins, any other N -> round(N * 2.4 mins).
 * - Speed Drill: round(N * 1.5 mins).
 */
export function computeLegitDurationSeconds(
  questionCount: number,
  subjects: string[],
  pace: MockPaceMode = "standard"
): number {
  const safeCount = Math.max(1, Math.min(100, Math.round(questionCount)));
  if (pace === "speed") {
    return Math.max(60, Math.round(safeCount * 90));
  }
  const subjCount = subjects.length;
  if (safeCount === 75 && (subjCount === 3 || subjCount === 0)) {
    return 180 * 60;
  }
  if (safeCount === 50 && subjCount === 2) {
    return 120 * 60;
  }
  if (safeCount === 25 && subjCount === 1) {
    return 60 * 60;
  }
  return Math.max(60, Math.round(safeCount * 144));
}

export function formatDurationLabel(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins < 60) {
    return `${mins} min`;
  }
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem === 0 ? `${hrs}h` : `${hrs}h ${rem}m`;
}

export function formatTimerClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

async function parseJsonOrThrow<T>(res: Response, fallbackMsg: string): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as { detail?: string };
  if (!res.ok) {
    throw new Error(data.detail || fallbackMsg);
  }
  return data as T;
}

export async function createSoloMockTest(
  title: string,
  config: MockTestConfig
): Promise<MockTestSession> {
  const res = await fetch("/api/mock-tests", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title,
      config,
      today_key: getLocalDateKey(),
    }),
  });
  const data = await parseJsonOrThrow<{ test: MockTestSession }>(
    res,
    "Failed to create mock test"
  );
  return data.test;
}

export async function fetchMockHistory(): Promise<MockTestSession[]> {
  const res = await fetch(
    `/api/mock-tests?today_key=${encodeURIComponent(getLocalDateKey())}`,
    { cache: "no-store" }
  );
  const data = await parseJsonOrThrow<{ items: MockTestSession[] }>(
    res,
    "Failed to load mock history"
  );
  return data.items;
}

export async function submitSoloMockTest(
  testId: string,
  answers: Record<string, string>,
  timeTakenSeconds: number
): Promise<MockTestSession> {
  const res = await fetch(`/api/mock-tests/${encodeURIComponent(testId)}/submit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      answers,
      time_taken_seconds: timeTakenSeconds,
      today_key: getLocalDateKey(),
    }),
  });
  const data = await parseJsonOrThrow<{ test: MockTestSession }>(
    res,
    "Failed to submit mock test"
  );
  return data.test;
}

export async function createFriendMockRoom(payload: {
  title: string;
  hostName: string;
  hostEmail: string;
  config: MockTestConfig;
  inviteEmails: string[];
}): Promise<{ room: MockRoom; invites: InviteDispatchResult[] }> {
  const res = await fetch("/api/mock-rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: payload.title,
      host_name: payload.hostName,
      host_email: payload.hostEmail,
      config: payload.config,
      invite_emails: payload.inviteEmails,
      today_key: getLocalDateKey(),
    }),
  });
  return parseJsonOrThrow<{ room: MockRoom; invites: InviteDispatchResult[] }>(
    res,
    "Failed to create friend mock room"
  );
}

export async function fetchMockRoom(
  roomCode: string
): Promise<{ room: MockRoom; viewer_user_id: string }> {
  const res = await fetch(
    `/api/mock-rooms/${encodeURIComponent(roomCode)}?today_key=${encodeURIComponent(getLocalDateKey())}`,
    { cache: "no-store" }
  );
  return parseJsonOrThrow<{ room: MockRoom; viewer_user_id: string }>(
    res,
    "Room not found"
  );
}

export async function joinMockRoom(
  roomCode: string,
  displayName: string,
  email: string
): Promise<{ room: MockRoom; viewer_user_id: string }> {
  const res = await fetch(`/api/mock-rooms/${encodeURIComponent(roomCode)}/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      display_name: displayName,
      email,
      today_key: getLocalDateKey(),
    }),
  });
  return parseJsonOrThrow<{ room: MockRoom; viewer_user_id: string }>(
    res,
    "Failed to join room"
  );
}

export async function inviteToMockRoom(
  roomCode: string,
  hostName: string,
  emails: string[]
): Promise<{ room: MockRoom; invites: InviteDispatchResult[] }> {
  const res = await fetch(`/api/mock-rooms/${encodeURIComponent(roomCode)}/invite`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      host_name: hostName,
      emails,
      today_key: getLocalDateKey(),
    }),
  });
  return parseJsonOrThrow<{ room: MockRoom; invites: InviteDispatchResult[] }>(
    res,
    "Failed to send invites"
  );
}

export async function startMockRoom(
  roomCode: string
): Promise<{ room: MockRoom; viewer_user_id: string }> {
  const res = await fetch(
    `/api/mock-rooms/${encodeURIComponent(roomCode)}/start?today_key=${encodeURIComponent(getLocalDateKey())}`,
    { method: "POST" }
  );
  return parseJsonOrThrow<{ room: MockRoom; viewer_user_id: string }>(
    res,
    "Failed to start room"
  );
}

export async function updateMockRoomProgress(
  roomCode: string,
  answeredCount: number
): Promise<void> {
  await fetch(`/api/mock-rooms/${encodeURIComponent(roomCode)}/progress`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      answered_count: answeredCount,
      today_key: getLocalDateKey(),
    }),
  }).catch(() => {});
}

export async function submitMockRoom(
  roomCode: string,
  answers: Record<string, string>,
  timeTakenSeconds: number
): Promise<{ room: MockRoom; viewer_user_id: string }> {
  const res = await fetch(`/api/mock-rooms/${encodeURIComponent(roomCode)}/submit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      answers,
      time_taken_seconds: timeTakenSeconds,
      today_key: getLocalDateKey(),
    }),
  });
  return parseJsonOrThrow<{ room: MockRoom; viewer_user_id: string }>(
    res,
    "Failed to submit room test"
  );
}
