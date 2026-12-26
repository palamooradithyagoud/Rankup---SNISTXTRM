"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  HelpCircle,
  Mail,
  Play,
  RefreshCw,
  Send,
  UserPlus,
  Users,
} from "lucide-react";
import { MockConfigBuilder } from "@/components/practice/mock-config-builder";
import { MockReportView } from "@/components/practice/mock-report-view";
import { MockTestRunner } from "@/components/practice/mock-test-runner";
import {
  computeLegitDurationSeconds,
  createFriendMockRoom,
  createSoloMockTest,
  fetchMockHistory,
  fetchMockRoom,
  formatDurationLabel,
  inviteToMockRoom,
  joinMockRoom,
  startMockRoom,
  submitMockRoom,
  submitSoloMockTest,
  updateMockRoomProgress,
} from "@/lib/mock-tests";
import { cn } from "@/lib/utils";
import type {
  InviteDispatchResult,
  MockRoom,
  MockTestConfig,
  MockTestSession,
} from "@/types/mock-test";

type MockViewMode =
  | "hub"
  | "solo-builder"
  | "friend-setup"
  | "invite-accept"
  | "room-lobby"
  | "running-solo"
  | "running-room"
  | "solo-results"
  | "room-results";

const DEFAULT_CONFIG: MockTestConfig = {
  exam: "jee-main",
  subjects: ["Physics", "Chemistry", "Mathematics"],
  chapters: [],
  topics: [],
  years: [],
  question_types: [],
  attempt_filter: "all",
  question_count: 75,
  auto_count: true,
  pace: "standard",
  duration_seconds: computeLegitDurationSeconds(
    75,
    ["Physics", "Chemistry", "Mathematics"],
    "standard"
  ),
  positive_marks: 4,
  negative_marks: 1,
  balanced_split: true,
};

export function MockTestsView() {
  const searchParams = useSearchParams();
  const initialRoomParam = searchParams.get("room")?.trim().toUpperCase() || "";

  const [viewMode, setViewMode] = useState<MockViewMode>(
    initialRoomParam ? "invite-accept" : "hub"
  );
  const [invitedRoomPreview, setInvitedRoomPreview] = useState<MockRoom | null>(null);
  const [loadingInvitePreview, setLoadingInvitePreview] = useState<boolean>(
    Boolean(initialRoomParam)
  );
  const [config, setConfig] = useState<MockTestConfig>(DEFAULT_CONFIG);
  const [testTitle, setTestTitle] = useState("Custom JEE Main Mock");
  const [history, setHistory] = useState<MockTestSession[]>([]);

  // Solo state
  const [activeSoloTest, setActiveSoloTest] = useState<MockTestSession | null>(null);
  const [soloQuestionTimes, setSoloQuestionTimes] = useState<Record<string, number>>({});
  const [roomQuestionTimes, setRoomQuestionTimes] = useState<Record<string, number>>({});

  // Friend Room state
  const [hostName, setHostName] = useState("Student");
  const [hostEmail, setHostEmail] = useState("");
  const [inviteEmailsText, setInviteEmailsText] = useState("");
  const [joinCodeInput, setJoinCodeInput] = useState(initialRoomParam);
  const [joinNameInput, setJoinNameInput] = useState("Friend");
  const [joinEmailInput, setJoinEmailInput] = useState("");
  const [activeRoom, setActiveRoom] = useState<MockRoom | null>(null);
  const [viewerUserId, setViewerUserId] = useState<string>("");
  const [inviteResults, setInviteResults] = useState<InviteDispatchResult[]>([]);
  const [extraInviteText, setExtraInviteText] = useState("");
  const [copiedCode, setCopiedCode] = useState(false);

  // Shared UI state
  const [friendTab, setFriendTab] = useState<"host" | "join">("host");
  const [busyAction, setBusyAction] = useState<
    "start-solo" | "create-room" | "join-room" | "send-invite" | "start-room" | "rematch" | null
  >(null);
  const [error, setError] = useState<string | null>(null);

  // Load current user profile (if signed in) + recent solo history
  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { authenticated?: boolean; user?: { name?: string; email?: string } } | null) => {
        if (data?.authenticated && data.user) {
          if (data.user.name) {
            setHostName(data.user.name);
            setJoinNameInput(data.user.name);
          }
          if (data.user.email) {
            setHostEmail(data.user.email);
            setJoinEmailInput(data.user.email);
          }
        }
      })
      .catch(() => {});

    fetchMockHistory()
      .then(setHistory)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!initialRoomParam) return;
    let cancelled = false;
    fetchMockRoom(initialRoomParam)
      .then((res) => {
        if (cancelled) return;
        setInvitedRoomPreview(res.room);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Invitation room not found");
      })
      .finally(() => {
        if (!cancelled) setLoadingInvitePreview(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialRoomParam]);

  // Poll Friend Room while in lobby, running-room, or room-results
  const refreshRoom = useCallback(async (code: string) => {
    try {
      const res = await fetchMockRoom(code);
      setActiveRoom(res.room);
      setViewerUserId(res.viewer_user_id);
      if (res.room.status === "active") {
        setViewMode((curr) => (curr === "room-lobby" ? "running-room" : curr));
      } else if (res.room.status === "finished") {
        setViewMode((curr) => (curr === "room-lobby" ? "room-results" : curr));
      }
    } catch {
      // Ignore transient poll errors
    }
  }, []);

  useEffect(() => {
    if (
      !activeRoom?.room_code ||
      (viewMode !== "room-lobby" &&
        viewMode !== "running-room" &&
        viewMode !== "room-results")
    ) {
      return;
    }
    const id = window.setInterval(() => {
      void refreshRoom(activeRoom.room_code);
    }, 3000);
    return () => window.clearInterval(id);
  }, [activeRoom?.room_code, refreshRoom, viewMode]);

  const handleStartSoloMock = async () => {
    setBusyAction("start-solo");
    setError(null);
    try {
      const test = await createSoloMockTest(testTitle, config);
      setActiveSoloTest(test);
      setViewMode("running-solo");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create mock test");
    } finally {
      setBusyAction(null);
    }
  };

  const handleSubmitSoloMock = async (
    answers: Record<string, string>,
    timeTakenSeconds: number,
    questionTimes: Record<string, number>
  ) => {
    if (!activeSoloTest) return;
    setSoloQuestionTimes(questionTimes);
    const submitted = await submitSoloMockTest(
      activeSoloTest.id,
      answers,
      timeTakenSeconds
    );
    setActiveSoloTest(submitted);
    setViewMode("solo-results");
    fetchMockHistory().then(setHistory).catch(() => {});
  };

  const parseEmails = (raw: string): string[] =>
    raw
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.includes("@"));

  const handleCreateRoom = async () => {
    setBusyAction("create-room");
    setError(null);
    try {
      const emails = parseEmails(inviteEmailsText);
      const res = await createFriendMockRoom({
        title: testTitle || "Friend Mock Room",
        hostName: hostName || "Host",
        hostEmail,
        config,
        inviteEmails: emails,
      });
      setActiveRoom(res.room);
      setViewerUserId(res.room.host_user_id);
      setInviteResults(res.invites);
      setViewMode("room-lobby");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create room");
    } finally {
      setBusyAction(null);
    }
  };

  const handleJoinRoom = async (codeOverride?: string) => {
    const code = (codeOverride ?? joinCodeInput).trim().toUpperCase();
    if (!code) {
      setError("Enter a room code like RNK-4829");
      return;
    }
    setBusyAction("join-room");
    setError(null);
    try {
      const res = await joinMockRoom(code, joinNameInput || "Friend", joinEmailInput);
      setActiveRoom(res.room);
      setViewerUserId(res.viewer_user_id);
      setViewMode(res.room.status === "active" ? "running-room" : "room-lobby");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join room");
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendExtraInvites = async () => {
    if (!activeRoom) return;
    const emails = parseEmails(extraInviteText);
    if (emails.length === 0) return;
    setBusyAction("send-invite");
    setError(null);
    try {
      const res = await inviteToMockRoom(
        activeRoom.room_code,
        hostName || "Host",
        emails
      );
      setActiveRoom(res.room);
      setInviteResults((prev) => [...prev, ...res.invites]);
      setExtraInviteText("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send invites");
    } finally {
      setBusyAction(null);
    }
  };

  const handleHostStartRoom = async () => {
    if (!activeRoom) return;
    setBusyAction("start-room");
    setError(null);
    try {
      const res = await startMockRoom(activeRoom.room_code);
      setActiveRoom(res.room);
      setViewerUserId(res.viewer_user_id);
      setViewMode("running-room");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start room");
    } finally {
      setBusyAction(null);
    }
  };

  const handleSubmitRoom = async (
    answers: Record<string, string>,
    timeTakenSeconds: number,
    questionTimes: Record<string, number>
  ) => {
    if (!activeRoom) return;
    setRoomQuestionTimes(questionTimes);
    const res = await submitMockRoom(
      activeRoom.room_code,
      answers,
      timeTakenSeconds
    );
    setActiveRoom(res.room);
    setViewerUserId(res.viewer_user_id);
    setViewMode("room-results");
  };

  const handleRematchRoom = async () => {
    if (!activeRoom) return;
    setBusyAction("rematch");
    setError(null);
    try {
      const friendEmails = activeRoom.participants
        .filter((p) => p.participant_key !== viewerUserId && p.email)
        .map((p) => p.email);
      const mergedConfig: MockTestConfig = {
        ...DEFAULT_CONFIG,
        ...activeRoom.config,
      };
      const res = await createFriendMockRoom({
        title: `${activeRoom.title} (Rematch)`,
        hostName: hostName || "Host",
        hostEmail,
        config: mergedConfig,
        inviteEmails: friendEmails,
      });
      setActiveRoom(res.room);
      setViewerUserId(res.room.host_user_id);
      setInviteResults(res.invites);
      setRoomQuestionTimes({});
      setViewMode("room-lobby");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start rematch");
    } finally {
      setBusyAction(null);
    }
  };

  const isHost = Boolean(
    activeRoom && viewerUserId && activeRoom.host_user_id === viewerUserId
  );

  return (
    <div className="min-h-screen bg-[#0B0C10] text-zinc-100">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_at_top,rgba(124,58,237,0.14),transparent_65%)]" />

      <div className="relative mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
        {/* ================================================================ */}
        {/* VIEW 1: TWO-WINDOW MOCK TESTS HUB                                */}
        {/* ================================================================ */}
        {viewMode === "hub" && (
          <>
            <header className="grid grid-cols-3 items-center">
              <div className="justify-self-start">
                <Link
                  href="/practice"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#13151C] px-3.5 py-2 text-xs font-semibold text-zinc-200 transition-all hover:border-white/20 hover:bg-[#1A1D26]"
                >
                  <ArrowLeft className="size-4" />
                  <span>Practice</span>
                </Link>
              </div>
              <div className="text-center">
                <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
                  Mock Tests
                </h1>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Choose Solo or Friend Mode
                </p>
              </div>
              <div />
            </header>

            <div className="mx-auto mt-10 grid max-w-4xl grid-cols-1 gap-6 md:grid-cols-2">
              {/* Window 1: Solo Mock Test */}
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setViewMode("solo-builder");
                }}
                className="group flex flex-col justify-between rounded-3xl border border-white/[0.09] bg-[#13151C] p-6 text-left shadow-[0_20px_50px_rgba(0,0,0,0.45)] transition-all duration-200 hover:-translate-y-0.5 hover:border-purple-500/50 hover:bg-[#161923]"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <div className="flex size-12 items-center justify-center rounded-2xl border border-purple-500/30 bg-purple-500/15 text-purple-300">
                      <ClipboardCheck className="size-6" />
                    </div>
                    <span className="rounded-full border border-purple-500/30 bg-purple-500/10 px-3 py-1 text-xs font-semibold text-purple-200">
                      Solo Mode
                    </span>
                  </div>

                  <h2 className="mt-5 text-xl font-bold tracking-tight text-white">
                    Mock Test
                  </h2>
                  <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                    Customize by attempted/unattempted PYQs, year, subject, chapter,
                    and question count with legit proportional timing.
                  </p>

                  <div className="mt-6 grid grid-cols-3 gap-2.5">
                    <div className="rounded-xl border border-white/[0.06] bg-[#0B0C10] p-2.5 text-center">
                      <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                        75 Qs
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-white">180 min</p>
                    </div>
                    <div className="rounded-xl border border-white/[0.06] bg-[#0B0C10] p-2.5 text-center">
                      <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                        50 Qs
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-white">120 min</p>
                    </div>
                    <div className="rounded-xl border border-white/[0.06] bg-[#0B0C10] p-2.5 text-center">
                      <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                        25 Qs
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-white">60 min</p>
                    </div>
                  </div>
                </div>

                <div className="mt-6 flex items-center justify-between rounded-2xl border border-purple-500/25 bg-purple-600/15 px-4 py-3 text-xs font-semibold text-purple-200 transition-colors group-hover:bg-purple-600 group-hover:text-white">
                  <span>Configure Solo Mock</span>
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                </div>
              </button>

              {/* Window 2: Friend Mock Room */}
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setViewMode("friend-setup");
                }}
                className="group flex flex-col justify-between rounded-3xl border border-white/[0.09] bg-[#13151C] p-6 text-left shadow-[0_20px_50px_rgba(0,0,0,0.45)] transition-all duration-200 hover:-translate-y-0.5 hover:border-cyan-500/50 hover:bg-[#161923]"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <div className="flex size-12 items-center justify-center rounded-2xl border border-cyan-500/30 bg-cyan-500/15 text-cyan-300">
                      <Users className="size-6" />
                    </div>
                    <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-semibold text-cyan-200">
                      Multiplayer
                    </span>
                  </div>

                  <h2 className="mt-5 text-xl font-bold tracking-tight text-white">
                    Friend Mock
                  </h2>
                  <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                    Create a custom room, send GitHub-style Gmail invitations to friends,
                    start together on separate devices, and compete live.
                  </p>

                  <div className="mt-6 grid grid-cols-3 gap-2.5">
                    <div className="rounded-xl border border-white/[0.06] bg-[#0B0C10] p-2.5 text-center">
                      <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                        Invite
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-cyan-300">Gmail</p>
                    </div>
                    <div className="rounded-xl border border-white/[0.06] bg-[#0B0C10] p-2.5 text-center">
                      <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                        Start
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-white">Host Sync</p>
                    </div>
                    <div className="rounded-xl border border-white/[0.06] bg-[#0B0C10] p-2.5 text-center">
                      <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                        Rank
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-emerald-300">Live</p>
                    </div>
                  </div>
                </div>

                <div className="mt-6 flex items-center justify-between rounded-2xl border border-cyan-500/25 bg-cyan-600/15 px-4 py-3 text-xs font-semibold text-cyan-200 transition-colors group-hover:bg-cyan-600 group-hover:text-white">
                  <span>Create or Join Room</span>
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                </div>
              </button>
            </div>
          </>
        )}

        {/* ================================================================ */}
        {/* VIEW 2: SOLO MOCK TEST BUILDER                                   */}
        {/* ================================================================ */}
        {viewMode === "solo-builder" && (
          <div className="space-y-5">
            <header className="grid grid-cols-3 items-center gap-3">
              <div className="justify-self-start">
                <button
                  type="button"
                  onClick={() => setViewMode("hub")}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#13151C] px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-white/20"
                >
                  <ArrowLeft className="size-4" />
                  <span>Mock Hub</span>
                </button>
              </div>
              <div className="text-center">
                <h1 className="text-lg font-bold text-white sm:text-xl">
                  Custom Solo Mock
                </h1>
                <p className="text-[11px] text-zinc-400">
                  Configure filters &amp; start timed test
                </p>
              </div>
              <div className="justify-self-end">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleStartSoloMock()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-purple-600 px-4 py-2 text-xs font-bold text-white hover:bg-purple-500 disabled:opacity-50"
                >
                  <Play className="size-3.5" />
                  <span>{busyAction === "start-solo" ? "Generating..." : "Start Mock"}</span>
                </button>
              </div>
            </header>

            {error && (
              <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-200">
                {error}
              </div>
            )}

            <div className="rounded-2xl border border-white/[0.08] bg-[#13151C] p-4">
              <label className="mb-1.5 block text-xs font-semibold text-zinc-300">
                Mock Test Title
              </label>
              <input
                type="text"
                value={testTitle}
                onChange={(e) => setTestTitle(e.target.value)}
                className="w-full rounded-xl border border-white/[0.08] bg-[#0B0C10] px-3.5 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
              />
            </div>

            <MockConfigBuilder value={config} onChange={setConfig} />

            {history.length > 0 && (
              <section className="rounded-2xl border border-white/[0.08] bg-[#13151C] p-4 sm:p-5">
                <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                  Recent Mock Tests
                </p>
                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {history.slice(0, 4).map((h) => (
                    <div
                      key={h.id}
                      className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#0B0C10] p-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-white">{h.title}</p>
                        <p className="text-[11px] text-zinc-400">
                          {h.question_ids.length} Qs &bull;{" "}
                          {formatDurationLabel(h.duration_seconds)}
                        </p>
                      </div>
                      <span className="rounded-lg bg-purple-500/15 px-2.5 py-1 font-bold text-purple-200">
                        {h.status === "submitted"
                          ? `${h.score}/${h.max_score}`
                          : "In Progress"}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* ================================================================ */}
        {/* VIEW 3: FRIEND MOCK SETUP (CREATE + GMAIL INVITE OR JOIN)        */}
        {/* ================================================================ */}
        {viewMode === "friend-setup" && (
          <div className="space-y-5">
            <header className="grid grid-cols-3 items-center gap-3">
              <div className="justify-self-start">
                <button
                  type="button"
                  onClick={() => setViewMode("hub")}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#13151C] px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-white/20"
                >
                  <ArrowLeft className="size-4" />
                  <span>Mock Hub</span>
                </button>
              </div>
              <div className="text-center">
                <h1 className="text-lg font-bold text-white sm:text-xl">
                  Friend Mock Room
                </h1>
                <p className="text-[11px] text-zinc-400">
                  Invite friends via Gmail or join with a code
                </p>
              </div>
              <div />
            </header>

            {error && (
              <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-200">
                {error}
              </div>
            )}

            {/* Symmetric 2-Tab Switcher: Host a Room | Join with Code */}
            <div className="grid grid-cols-2 gap-2 rounded-2xl border border-white/[0.08] bg-[#13151C] p-1.5">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setFriendTab("host");
                }}
                className={cn(
                  "inline-flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold transition-colors",
                  friendTab === "host"
                    ? "bg-purple-600 text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                )}
              >
                <Mail className="size-3.5" />
                <span>Host a Room &amp; Invite</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setFriendTab("join");
                }}
                className={cn(
                  "inline-flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold transition-colors",
                  friendTab === "join"
                    ? "bg-cyan-600 text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                )}
              >
                <UserPlus className="size-3.5" />
                <span>Join with Room Code</span>
              </button>
            </div>

            {friendTab === "join" ? (
              <section className="rounded-2xl border border-cyan-500/25 bg-[#13151C] p-5">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-cyan-300">
                  <UserPlus className="size-4" />
                  <span>Join Friend&apos;s Room</span>
                </div>
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <input
                    type="text"
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                    placeholder="Room Code (e.g. RNK-A1B2C3)"
                    className="rounded-xl border border-white/10 bg-[#0B0C10] px-3 py-2 text-xs font-semibold text-white uppercase focus:border-cyan-500 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={joinNameInput}
                    onChange={(e) => setJoinNameInput(e.target.value)}
                    placeholder="Your Name"
                    className="rounded-xl border border-white/10 bg-[#0B0C10] px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  />
                  <input
                    type="email"
                    value={joinEmailInput}
                    onChange={(e) => setJoinEmailInput(e.target.value)}
                    placeholder="Your Gmail (optional)"
                    className="rounded-xl border border-white/10 bg-[#0B0C10] px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleJoinRoom()}
                    className="rounded-xl bg-cyan-600 px-4 py-2 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-50"
                  >
                    {busyAction === "join-room" ? "Joining..." : "Accept & Join Room"}
                  </button>
                </div>
              </section>
            ) : (
              <>
                <section className="rounded-2xl border border-purple-500/25 bg-[#13151C] p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-purple-300">
                      <Mail className="size-4" />
                      <span>Host a New Room &amp; Invite via Gmail</span>
                    </div>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleCreateRoom()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-purple-600 px-4 py-2 text-xs font-bold text-white hover:bg-purple-500 disabled:opacity-50"
                    >
                      <Send className="size-3.5" />
                      <span>
                        {busyAction === "create-room"
                          ? "Creating Room..."
                          : "Create Room & Send Invites"}
                      </span>
                    </button>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                        Room Title
                      </label>
                      <input
                        type="text"
                        value={testTitle}
                        onChange={(e) => setTestTitle(e.target.value)}
                        className="w-full rounded-xl border border-white/10 bg-[#0B0C10] px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                        Your Host Name
                      </label>
                      <input
                        type="text"
                        value={hostName}
                        onChange={(e) => setHostName(e.target.value)}
                        className="w-full rounded-xl border border-white/10 bg-[#0B0C10] px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                        Friend Gmail Addresses (comma-separated)
                      </label>
                      <input
                        type="text"
                        value={inviteEmailsText}
                        onChange={(e) => setInviteEmailsText(e.target.value)}
                        placeholder="friend1@gmail.com, friend2@gmail.com"
                        className="w-full rounded-xl border border-white/10 bg-[#0B0C10] px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
                      />
                    </div>
                  </div>
                </section>

                <MockConfigBuilder value={config} onChange={setConfig} />
              </>
            )}
          </div>
        )}

        {/* ================================================================ */}
        {/* VIEW 3B: GMAIL INVITATION ACCEPT CARD (READ-ONLY TEST INFO)      */}
        {/* ================================================================ */}
        {viewMode === "invite-accept" && (
          <div className="mx-auto max-w-xl space-y-5">
            <header className="grid grid-cols-3 items-center gap-3">
              <div className="justify-self-start">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setViewMode("hub");
                  }}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#13151C] px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-white/20"
                >
                  <ArrowLeft className="size-4" />
                  <span>Mock Hub</span>
                </button>
              </div>
              <div className="text-center">
                <h1 className="text-lg font-bold text-white sm:text-xl">
                  Mock Invitation
                </h1>
                <p className="text-[11px] text-zinc-400">
                  Room {initialRoomParam}
                </p>
              </div>
              <div />
            </header>

            {error && (
              <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-3.5 text-center text-xs text-red-200">
                {error}
              </div>
            )}

            {loadingInvitePreview ? (
              <div className="h-72 animate-pulse rounded-3xl border border-white/[0.08] bg-[#13151C]" />
            ) : invitedRoomPreview ? (
              <section className="rounded-3xl border border-cyan-500/30 bg-[#13151C] p-6 shadow-[0_20px_50px_rgba(0,0,0,0.45)]">
                <div className="flex items-center justify-between">
                  <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-[11px] font-semibold text-cyan-300">
                    Invited by {invitedRoomPreview.host_name}
                  </span>
                  <span className="rounded-md bg-white/[0.08] px-2.5 py-1 text-xs font-bold text-purple-300">
                    {invitedRoomPreview.room_code}
                  </span>
                </div>

                <h2 className="mt-4 text-xl font-bold text-white">
                  {invitedRoomPreview.title}
                </h2>
                <p className="mt-1 text-xs text-zinc-400">
                  Review the test details below and click Accept &amp; Join to enter the room lobby.
                </p>

                {/* Read-only Test Information */}
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <div className="rounded-2xl border border-white/[0.07] bg-[#0B0C10] p-3.5">
                    <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                      Questions
                    </p>
                    <p className="mt-1 text-base font-bold text-white">
                      {invitedRoomPreview.question_ids.length} Qs
                    </p>
                  </div>
                  <div className="rounded-2xl border border-white/[0.07] bg-[#0B0C10] p-3.5">
                    <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                      Duration
                    </p>
                    <p className="mt-1 text-base font-bold text-emerald-300">
                      {formatDurationLabel(invitedRoomPreview.duration_seconds)}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-white/[0.07] bg-[#0B0C10] p-3.5">
                    <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                      Subjects
                    </p>
                    <p className="mt-1 text-xs font-semibold text-zinc-200">
                      {(invitedRoomPreview.config.subjects ?? []).length > 0
                        ? invitedRoomPreview.config.subjects?.join(", ")
                        : "Physics, Chemistry, Mathematics"}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-white/[0.07] bg-[#0B0C10] p-3.5">
                    <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                      Marking Scheme
                    </p>
                    <p className="mt-1 text-xs font-semibold text-zinc-200">
                      +{invitedRoomPreview.config.positive_marks ?? 4} / -
                      {invitedRoomPreview.config.negative_marks ?? 1}
                    </p>
                  </div>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                      Your Name
                    </label>
                    <input
                      type="text"
                      value={joinNameInput}
                      onChange={(e) => setJoinNameInput(e.target.value)}
                      placeholder="Enter your name"
                      className="w-full rounded-xl border border-white/10 bg-[#0B0C10] px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                      Your Gmail (optional)
                    </label>
                    <input
                      type="email"
                      value={joinEmailInput}
                      onChange={(e) => setJoinEmailInput(e.target.value)}
                      placeholder="friend@gmail.com"
                      className="w-full rounded-xl border border-white/10 bg-[#0B0C10] px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleJoinRoom(invitedRoomPreview.room_code)}
                  className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-600 to-blue-600 px-5 py-3.5 text-sm font-bold text-white shadow-lg transition-all hover:from-cyan-500 hover:to-blue-500 disabled:opacity-50"
                >
                  <CheckCircle2 className="size-4" />
                  <span>
                    {busyAction === "join-room"
                      ? "Joining Room..."
                      : "Accept & Join Mock Test"}
                  </span>
                </button>
              </section>
            ) : null}
          </div>
        )}

        {/* ================================================================ */}
        {/* VIEW 4: LIVE FRIEND ROOM LOBBY                                   */}
        {/* ================================================================ */}
        {viewMode === "room-lobby" && activeRoom && (
          <div className="space-y-5">
            <header className="grid grid-cols-3 items-center gap-3">
              <div className="justify-self-start">
                <button
                  type="button"
                  onClick={() => setViewMode("friend-setup")}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#13151C] px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-white/20"
                >
                  <ArrowLeft className="size-4" />
                  <span>Leave Lobby</span>
                </button>
              </div>
              <div className="text-center">
                <h1 className="text-lg font-bold text-white sm:text-xl">
                  {activeRoom.title}
                </h1>
                <p className="text-[11px] text-zinc-400">
                  Room Code:{" "}
                  <strong className="text-purple-300">{activeRoom.room_code}</strong>
                </p>
              </div>
              <div className="justify-self-end">
                <button
                  type="button"
                  onClick={() => {
                    const url = `${window.location.origin}/practice/mock-tests?room=${activeRoom.room_code}`;
                    navigator.clipboard?.writeText(url).catch(() => {});
                    setCopiedCode(true);
                    window.setTimeout(() => setCopiedCode(false), 2000);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#13151C] px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-white/25"
                >
                  {copiedCode ? (
                    <Check className="size-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="size-3.5" />
                  )}
                  <span>{copiedCode ? "Copied Link" : "Copy Invite Link"}</span>
                </button>
              </div>
            </header>

            {error && (
              <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-200">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              {/* Left: Room Rules & Host Start */}
              <section className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#13151C] p-5">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                    Test Configuration
                  </p>
                  <div className="mt-4 grid grid-cols-2 gap-3">
                    <div className="rounded-xl border border-white/[0.06] bg-[#0B0C10] p-3">
                      <p className="text-[10px] uppercase text-zinc-500">Questions</p>
                      <p className="mt-0.5 text-lg font-bold text-white">
                        {activeRoom.question_ids.length}
                      </p>
                    </div>
                    <div className="rounded-xl border border-white/[0.06] bg-[#0B0C10] p-3">
                      <p className="text-[10px] uppercase text-zinc-500">Duration</p>
                      <p className="mt-0.5 text-lg font-bold text-emerald-300">
                        {formatDurationLabel(activeRoom.duration_seconds)}
                      </p>
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-zinc-400">
                    Subjects:{" "}
                    <strong className="text-zinc-200">
                      {(activeRoom.config.subjects ?? []).length > 0
                        ? activeRoom.config.subjects?.join(", ")
                        : "Physics, Chemistry, Mathematics"}
                    </strong>
                  </p>
                </div>

                <div className="mt-6">
                  {isHost ? (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleHostStartRoom()}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 px-5 py-3.5 text-sm font-bold text-white shadow-lg hover:from-purple-500 hover:to-indigo-500 disabled:opacity-50"
                    >
                      <Play className="size-4" />
                      <span>
                        {busyAction === "start-room"
                          ? "Starting..."
                          : "Start Mock Test for Everyone"}
                      </span>
                    </button>
                  ) : (
                    <div className="flex items-center justify-center gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs font-semibold text-amber-200">
                      <RefreshCw className="size-4 animate-spin" />
                      <span>Waiting for {activeRoom.host_name} (Host) to start...</span>
                    </div>
                  )}
                </div>
              </section>

              {/* Right: Participants & Gmail Invite */}
              <section className="space-y-4 rounded-2xl border border-white/[0.08] bg-[#13151C] p-5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                    Participants ({activeRoom.participants.length})
                  </p>
                  <button
                    type="button"
                    onClick={() => void refreshRoom(activeRoom.room_code)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple-300 hover:text-purple-200"
                  >
                    <RefreshCw className="size-3" />
                    <span>Refresh</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {activeRoom.participants.map((p) => (
                    <div
                      key={p.participant_key}
                      className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#0B0C10] px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-white">
                          {p.display_name}
                          {p.is_host ? " (Host)" : ""}
                        </p>
                        {p.email && (
                          <p className="text-[10px] text-zinc-500">{p.email}</p>
                        )}
                      </div>
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-0.5 text-[10px] font-semibold",
                          p.invite_status === "invited"
                            ? "bg-amber-500/15 text-amber-300"
                            : "bg-emerald-500/15 text-emerald-300"
                        )}
                      >
                        {p.invite_status === "invited" ? "Gmail Invited" : "Joined"}
                      </span>
                    </div>
                  ))}
                </div>

                {isHost && (
                  <div className="border-t border-white/[0.06] pt-3">
                    <label className="mb-1.5 block text-[11px] font-medium text-zinc-400">
                      Invite more friends via Gmail
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={extraInviteText}
                        onChange={(e) => setExtraInviteText(e.target.value)}
                        placeholder="friend@gmail.com"
                        className="flex-1 rounded-xl border border-white/10 bg-[#0B0C10] px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleSendExtraInvites()}
                        className="rounded-xl bg-purple-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-50"
                      >
                        {busyAction === "send-invite" ? "Sending..." : "Send"}
                      </button>
                    </div>
                  </div>
                )}

                {inviteResults.length > 0 && (
                  <div className="space-y-1 rounded-xl border border-white/[0.06] bg-[#0B0C10] p-2.5 text-[11px]">
                    {inviteResults.map((ir) => (
                      <p
                        key={ir.email}
                        className={ir.sent ? "text-emerald-300" : "text-amber-300"}
                      >
                        {ir.email}:{" "}
                        {ir.sent
                          ? "Gmail invitation sent!"
                          : ir.detail || ir.reason || "Invite logged"}
                      </p>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* VIEW 5: SOLO MOCK RUNNER                                         */}
        {/* ================================================================ */}
        {viewMode === "running-solo" && activeSoloTest?.questions && (
          <MockTestRunner
            draftKey={`solo-${activeSoloTest.id}`}
            title={activeSoloTest.title}
            questions={activeSoloTest.questions}
            durationSeconds={activeSoloTest.duration_seconds}
            mode="solo"
            onSubmit={handleSubmitSoloMock}
          />
        )}

        {/* ================================================================ */}
        {/* VIEW 6: FRIEND ROOM RUNNER                                       */}
        {/* ================================================================ */}
        {viewMode === "running-room" && activeRoom?.questions && (
          <MockTestRunner
            draftKey={`room-${activeRoom.room_code}`}
            title={`${activeRoom.title} (${activeRoom.room_code})`}
            questions={activeRoom.questions}
            durationSeconds={activeRoom.duration_seconds}
            startedAtIso={activeRoom.started_at}
            mode="friend_room"
            participants={activeRoom.participants}
            onProgress={(count) =>
              void updateMockRoomProgress(activeRoom.room_code, count)
            }
            onSubmit={handleSubmitRoom}
          />
        )}

        {/* ================================================================ */}
        {/* VIEW 7: SOLO RESULTS & REPORT                                    */}
        {/* ================================================================ */}
        {viewMode === "solo-results" && activeSoloTest?.questions && (
          <div className="space-y-5">
            <header className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setViewMode("hub")}
                className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#13151C] px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-white/20"
              >
                <ArrowLeft className="size-4" />
                <span>Mock Hub</span>
              </button>
              <h1 className="text-lg font-bold text-white">{activeSoloTest.title}</h1>
              <Link
                href="/practice/notebooks"
                className="inline-flex items-center gap-1.5 rounded-xl border border-purple-500/30 bg-purple-500/15 px-3.5 py-2 text-xs font-semibold text-purple-200"
              >
                <HelpCircle className="size-3.5" />
                <span>Doubt Queue</span>
              </Link>
            </header>

            <MockReportView
              title={activeSoloTest.title}
              source="mock_test"
              questions={activeSoloTest.questions}
              myAnswers={activeSoloTest.answers}
              timeTakenSeconds={activeSoloTest.time_taken_seconds}
              questionTimes={soloQuestionTimes}
              positiveMarks={activeSoloTest.config.positive_marks ?? 4}
              negativeMarks={activeSoloTest.config.negative_marks ?? 1}
            />
          </div>
        )}

        {/* ================================================================ */}
        {/* VIEW 8: FRIEND ROOM RESULTS, COMPARISON & REPORT                 */}
        {/* ================================================================ */}
        {viewMode === "room-results" && activeRoom?.questions && (
          <div className="space-y-5">
            <header className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setViewMode("hub")}
                className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#13151C] px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-white/20"
              >
                <ArrowLeft className="size-4" />
                <span>Mock Hub</span>
              </button>
              <div className="text-center">
                <h1 className="text-lg font-bold text-white">
                  Room Report &bull; {activeRoom.room_code}
                </h1>
                <p className="text-[11px] text-zinc-400">{activeRoom.title}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleRematchRoom()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/30 bg-cyan-500/15 px-3.5 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50"
                >
                  <RefreshCw className="size-3.5" />
                  <span>{busyAction === "rematch" ? "Creating..." : "Rematch"}</span>
                </button>
                <Link
                  href="/practice/notebooks"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-purple-500/30 bg-purple-500/15 px-3.5 py-2 text-xs font-semibold text-purple-200"
                >
                  <HelpCircle className="size-3.5" />
                  <span>Doubt Queue</span>
                </Link>
              </div>
            </header>

            <MockReportView
              title={`${activeRoom.title} (${activeRoom.room_code})`}
              source="friend_room"
              questions={activeRoom.questions}
              myAnswers={
                activeRoom.participants.find((p) => p.participant_key === viewerUserId)
                  ?.answers ?? {}
              }
              timeTakenSeconds={
                activeRoom.participants.find((p) => p.participant_key === viewerUserId)
                  ?.time_taken_seconds ?? 0
              }
              questionTimes={roomQuestionTimes}
              positiveMarks={activeRoom.config.positive_marks ?? 4}
              negativeMarks={activeRoom.config.negative_marks ?? 1}
              participants={activeRoom.participants}
              viewerUserId={viewerUserId}
            />
          </div>
        )}
      </div>
    </div>
  );
}
