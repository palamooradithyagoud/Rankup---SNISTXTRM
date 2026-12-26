"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowLeft,
  Calendar,
  ExternalLink,
  Pencil,
  PlayCircle,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { ALL_PRACTICE_EXAMS } from "@/data/exams";
import { getExamAttemptGroups, getExamCountdown, getLocalDateKey } from "@/lib/daily-goal";
import {
  getProfileSnapshot,
  getResolvedProfile,
  getServerProfileSnapshot,
  saveStudentProfile,
  subscribeProfile,
} from "@/lib/student-profile";
import { cn } from "@/lib/utils";

export function MyExamsView() {
  const rawProfile = useSyncExternalStore(
    subscribeProfile,
    getProfileSnapshot,
    getServerProfileSnapshot
  );
  const profile = getResolvedProfile(rawProfile);

  const [todayKey, setTodayKey] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [modalExamId, setModalExamId] = useState<string | null>(null);
  const [draftDateKey, setDraftDateKey] = useState<string>("");
  const [detailsExamId, setDetailsExamId] = useState<string | null>(null);
  const [widgetTipOpen, setWidgetTipOpen] = useState(false);

  useEffect(() => {
    const key = getLocalDateKey();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTodayKey(key);
  }, []);

  useEffect(() => {
    if (!modalExamId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setModalExamId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalExamId]);

  const targetedExams = profile.exams
    .map((id) => ALL_PRACTICE_EXAMS.find((exam) => exam.id === id))
    .filter((exam): exam is NonNullable<typeof exam> => Boolean(exam));

  const otherExams = ALL_PRACTICE_EXAMS.filter((exam) => !profile.exams.includes(exam.id));

  const modalExam = modalExamId
    ? (ALL_PRACTICE_EXAMS.find((exam) => exam.id === modalExamId) ?? null)
    : null;
  const modalSavedDateKey = modalExam
    ? getExamCountdown(modalExam.id, profile.examYear, todayKey, profile.examDates?.[modalExam.id])
        .dateKey
    : "";
  const modalAttemptGroups = modalExam ? getExamAttemptGroups(modalExam.id, profile.examYear) : [];
  const hasDateChange = Boolean(draftDateKey && draftDateKey !== modalSavedDateKey);

  const openUpdateModal = (examId: string) => {
    const current = getExamCountdown(
      examId,
      profile.examYear,
      todayKey,
      profile.examDates?.[examId]
    );
    setDraftDateKey(current.dateKey);
    setModalExamId(examId);
  };

  const handleAddExam = (examId: string) => {
    if (profile.exams.includes(examId)) return;
    saveStudentProfile({
      ...profile,
      exams: [...profile.exams, examId],
    });
  };

  const handleRemoveExam = (examId: string) => {
    if (profile.exams.length <= 1) return;
    saveStudentProfile({
      ...profile,
      exams: profile.exams.filter((id) => id !== examId),
    });
    if (modalExamId === examId) setModalExamId(null);
  };

  const handleSaveExamDate = () => {
    if (!modalExam || !hasDateChange) return;
    saveStudentProfile({
      ...profile,
      exams: [modalExam.id, ...profile.exams.filter((id) => id !== modalExam.id)],
      examDates: {
        ...(profile.examDates ?? {}),
        [modalExam.id]: draftDateKey,
      },
    });
    setModalExamId(null);
  };

  return (
    <main
      data-testid="my-exams-page"
      className="flex min-h-screen w-full justify-center bg-[#18181b] text-white"
    >
      <div className="flex min-h-screen w-full max-w-[460px] flex-col bg-[#1d1d1d] px-4 pt-5 pb-12">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-3">
          <Link
            href="/practice"
            aria-label="Back to practice"
            className="flex size-10 items-center justify-center rounded-full border border-white/15 bg-white/[0.04] text-white transition-colors hover:bg-white/[0.09]"
          >
            <ArrowLeft className="size-4.5" />
          </Link>

          <button
            type="button"
            onClick={() => setWidgetTipOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.08]"
          >
            <PlayCircle className="size-3.5 text-zinc-300" />
            <span>How to Add Widget?</span>
          </button>
        </div>

        {widgetTipOpen && (
          <div className="mt-3 rounded-xl border border-white/12 bg-[#252529] px-3.5 py-2.5 text-xs leading-relaxed text-zinc-300">
            Your first exam in <span className="font-semibold text-white">My Targeted Exams</span>{" "}
            powers the live countdown widget on the Practice dashboard. Tap{" "}
            <span className="font-semibold text-white">Update</span> to pick your exact exam attempt
            date.
          </div>
        )}

        <h1 className="mt-5 text-[1.6rem] leading-tight font-bold tracking-tight text-white">
          My Exams
        </h1>

        <div className="my-4 h-px w-full bg-white/10" />

        {/* Targeted Exams Section */}
        <section aria-label="My Targeted Exams" data-testid="targeted-exams-section">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">My Targeted Exams</h2>
            <button
              type="button"
              onClick={() => setEditMode((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 transition-colors hover:text-white"
            >
              <Pencil className="size-3.5" />
              <span>{editMode ? "Done" : "Edit"}</span>
            </button>
          </div>

          <div className="mt-3 space-y-3">
            {targetedExams.map((exam, idx) => {
              const countdown = getExamCountdown(
                exam.id,
                profile.examYear,
                todayKey,
                profile.examDates?.[exam.id]
              );
              const isUrgent = countdown.daysLeft !== null && countdown.daysLeft <= 45;
              const isDetailsOpen = detailsExamId === exam.id;

              return (
                <div
                  key={exam.id}
                  data-testid={`targeted-exam-card-${exam.id}`}
                  className={cn(
                    "rounded-2xl border p-3.5 transition-colors",
                    isUrgent
                      ? "border-[#ffa00a]/20 bg-[linear-gradient(135deg,rgba(255,160,10,0.09)_0%,rgba(34,34,38,0.96)_62%)]"
                      : "border-emerald-500/20 bg-[linear-gradient(135deg,rgba(16,185,129,0.09)_0%,rgba(34,34,38,0.96)_62%)]"
                  )}
                >
                  <div className="flex items-center gap-3">
                    {/* Left Countdown Box */}
                    <div className="flex w-[74px] shrink-0 flex-col items-center justify-center rounded-xl border border-white/10 bg-[#18181b]/90 px-2 py-2.5 text-center">
                      <span
                        className={cn(
                          "text-[1.4rem] leading-none font-extrabold tabular-nums",
                          isUrgent ? "text-[#ffa00a]" : "text-[#10b981]"
                        )}
                      >
                        {countdown.daysLeft ?? "--"}
                      </span>
                      <span className="mt-1 text-[10.5px] font-medium text-zinc-400">
                        Days Left
                      </span>
                    </div>

                    {/* Center Exam Details */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <Image
                          src={exam.logoSrc}
                          alt={exam.label}
                          width={18}
                          height={18}
                          unoptimized
                          className="size-4.5 shrink-0 rounded-full bg-white object-contain p-[1px]"
                        />
                        <p className="truncate text-[14px] font-bold tracking-tight text-white">
                          {exam.label} {countdown.targetYear}
                        </p>
                      </div>

                      <div className="mt-1 flex items-center gap-1.5 text-xs text-zinc-400">
                        <Calendar className="size-3.5 shrink-0" />
                        <span>{countdown.shortDate}</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => setDetailsExamId(isDetailsOpen ? null : exam.id)}
                        className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-[#3b82f6] hover:underline"
                      >
                        <span>View Details</span>
                        <ExternalLink className="size-3" />
                      </button>
                    </div>

                    {/* Right Action Pill */}
                    {editMode ? (
                      <button
                        type="button"
                        disabled={targetedExams.length <= 1}
                        onClick={() => handleRemoveExam(exam.id)}
                        className={cn(
                          "inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                          targetedExams.length <= 1
                            ? "cursor-not-allowed border-white/10 bg-white/[0.03] text-zinc-500"
                            : "border-rose-500/35 bg-rose-500/12 text-rose-300 hover:bg-rose-500/20"
                        )}
                      >
                        <Trash2 className="size-3" />
                        <span>Remove</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openUpdateModal(exam.id)}
                        className="shrink-0 rounded-full border border-white/20 bg-[#222226] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:border-white/35 hover:bg-white/10"
                      >
                        Update
                      </button>
                    )}
                  </div>

                  {isDetailsOpen && (
                    <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-2.5 text-xs text-zinc-300">
                      <span>{exam.meta}</span>
                      <span className="text-zinc-400">
                        {idx === 0 ? "Primary dashboard exam" : "Targeted exam"}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Other Exams Section */}
        <section aria-label="Other Exams" data-testid="other-exams-section" className="mt-7">
          <h2 className="text-sm font-semibold text-white">Other Exams</h2>

          <div className="mt-3 space-y-3">
            {otherExams.map((exam) => {
              const countdown = getExamCountdown(exam.id, profile.examYear, todayKey);
              const isDetailsOpen = detailsExamId === exam.id;

              return (
                <div
                  key={exam.id}
                  data-testid={`other-exam-card-${exam.id}`}
                  className="rounded-2xl border border-white/[0.11] bg-[#222226] p-3.5"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/12 bg-white p-1.5">
                      <Image
                        src={exam.logoSrc}
                        alt={exam.label}
                        width={36}
                        height={36}
                        unoptimized
                        className="size-full object-contain"
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-bold tracking-tight text-white">
                        {exam.label} {countdown.targetYear}
                      </p>

                      <div className="mt-1 flex items-center gap-1.5 text-xs text-zinc-400">
                        <Calendar className="size-3.5 shrink-0" />
                        <span>{countdown.shortDate}</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => setDetailsExamId(isDetailsOpen ? null : exam.id)}
                        className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-[#3b82f6] hover:underline"
                      >
                        <span>View Details</span>
                        <ExternalLink className="size-3" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleAddExam(exam.id)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/20 bg-[#1b1b1e] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:border-[#e60099] hover:bg-[#e60099]/15"
                    >
                      <Plus className="size-3.5" />
                      <span>Add</span>
                    </button>
                  </div>

                  {isDetailsOpen && (
                    <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-2.5 text-xs text-zinc-300">
                      <span>{exam.meta}</span>
                      <span className="text-zinc-400">{countdown.dateLabel}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Blurred Bottom-Sheet Modal: Select Your Exam Date */}
      {modalExam && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="exam-date-modal-title"
          data-testid="exam-date-modal"
          onClick={() => setModalExamId(null)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-end bg-black/55 backdrop-blur-md"
        >
          {/* Floating Close Circle Above Sheet */}
          <button
            type="button"
            aria-label="Close exam date selector"
            onClick={() => setModalExamId(null)}
            className="mb-4 flex size-11 items-center justify-center rounded-full border border-white/20 bg-[#25252b]/90 text-white shadow-lg transition-colors hover:bg-[#313139]"
          >
            <X className="size-4.5" />
          </button>

          {/* Dark Modal Sheet */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[460px] rounded-t-[26px] border-t border-white/15 bg-[#1b1c20] px-5 pt-6 pb-7 shadow-[0_-20px_50px_rgba(0,0,0,0.65)]"
          >
            <h2
              id="exam-date-modal-title"
              className="text-[1.2rem] font-bold tracking-tight text-white"
            >
              Select Your Exam Date
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              Please select your {modalExam.label} {profile.examYear} exam date.
            </p>

            <div className="my-4 h-px w-full bg-white/10" />

            <div className="max-h-[42vh] [scrollbar-width:none] space-y-5 overflow-y-auto pr-0.5 [&::-webkit-scrollbar]:hidden">
              {modalAttemptGroups.map((group) => (
                <div key={group.title}>
                  <h3 className="text-sm font-semibold text-white">{group.title}</h3>
                  <div className="mt-3 grid grid-cols-5 gap-2.5">
                    {group.options.map((opt) => {
                      const selected = draftDateKey === opt.dateKey;
                      return (
                        <button
                          key={opt.dateKey}
                          type="button"
                          aria-pressed={selected}
                          data-testid={`exam-date-option-${opt.dateKey}`}
                          onClick={() => setDraftDateKey(opt.dateKey)}
                          className={cn(
                            "flex flex-col items-center justify-center rounded-xl border py-2.5 text-center transition-colors",
                            selected
                              ? "border-[#3b82f6] bg-[#3b82f6]/12"
                              : "border-white/15 bg-[#222328] hover:border-white/30"
                          )}
                        >
                          <span
                            className={cn(
                              "text-[11px] font-medium",
                              selected ? "text-zinc-200" : "text-zinc-400"
                            )}
                          >
                            {opt.monthShort}
                          </span>
                          <span className="mt-1 text-sm font-bold text-white tabular-nums">
                            {opt.day}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-5 border-t border-white/10 pt-4">
              <button
                type="button"
                disabled={!hasDateChange}
                data-testid="confirm-update-exam-date-btn"
                onClick={handleSaveExamDate}
                className={cn(
                  "w-full rounded-full py-3.5 text-sm font-semibold transition-colors",
                  hasDateChange
                    ? "bg-[#3b82f6] text-white hover:bg-[#2563eb]"
                    : "cursor-not-allowed bg-[#3b5984] text-[#0b1324]"
                )}
              >
                Update
              </button>

              <button
                type="button"
                disabled={targetedExams.length <= 1}
                data-testid="modal-remove-exam-btn"
                onClick={() => handleRemoveExam(modalExam.id)}
                className={cn(
                  "mt-3 w-full rounded-full border py-3.5 text-sm font-semibold transition-colors",
                  targetedExams.length <= 1
                    ? "cursor-not-allowed border-white/10 text-zinc-500"
                    : "border-white/18 bg-transparent text-[#ff5a5f] hover:border-rose-500/45 hover:bg-rose-500/10"
                )}
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
