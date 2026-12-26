"use client";

import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowUpRight, Wifi } from "lucide-react";
import { ArcheryTargetSvg } from "@/components/loader/archery-target-svg";
import { SITE_CONFIG } from "@/config/site";
import { ENGINEERING_EXAMS, EXAM_LOGOS, MEDICAL_EXAMS } from "@/data/exams";
import { ensureDailyGoalInitialized, getLocalDateKey } from "@/lib/daily-goal";
import { resetProgressMemory } from "@/lib/progress-db-store";
import {
  markLoginCelebration,
  preloadHighFiveAudio,
  saveStudentProfile,
  syncStudentProfileFromAuthUser,
  type AuthUserProfile,
} from "@/lib/student-profile";
import { cn } from "@/lib/utils";

type FlowStage =
  "google" | "mobile" | "stream" | "classLevel" | "examYear" | "exams" | "name" | "complete";

type StreamId = "engineering" | "medical";

const ONBOARDING_STAGES: FlowStage[] = ["stream", "classLevel", "examYear", "exams", "name"];

const STREAM_OPTIONS: { id: StreamId; label: string }[] = [
  { id: "engineering", label: "Engineering" },
  { id: "medical", label: "Medical" },
];

const CLASS_OPTIONS = ["Class 11", "Class 12", "1st Time Dropper", "2nd Time Dropper"] as const;

const YEAR_OPTIONS = ["2027", "2028", "2029"] as const;

function getInitials(name: string): string {
  const cleaned = name.trim().replace(/[^a-zA-Z0-9\s]/g, "");
  if (!cleaned) return "PR";
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function getHandle(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  return slug ? `@${slug}` : "@student";
}

export function OnboardingFlow() {
  const router = useRouter();
  const [stage, setStage] = useState<FlowStage>("google");
  const [authMethod, setAuthMethod] = useState<"google" | "mobile">("google");
  const [mobileNumber, setMobileNumber] = useState("");
  const [otpDigits, setOtpDigits] = useState<string[]>(["", "", "", "", "", ""]);
  const [resendSeconds, setResendSeconds] = useState(30);
  const [otpDeliveryState, setOtpDeliveryState] = useState<"idle" | "sending" | "sent" | "error">(
    "idle"
  );
  const [otpStatusMessage, setOtpStatusMessage] = useState<string | null>(null);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [selectedStream, setSelectedStream] = useState<StreamId>("engineering");
  const [selectedClass, setSelectedClass] = useState<string>("");
  const [selectedYear, setSelectedYear] = useState<string>("");
  const [selectedExams, setSelectedExams] = useState<string[]>([]);
  const [displayName, setDisplayName] = useState("Practice Student");
  const [cardMotion, setCardMotion] = useState({
    x: 0,
    y: 0,
    swingZ: 0,
    tiltX: 0,
    tiltY: 0,
    dragging: false,
  });
  const dragOriginRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const otpInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const lastDispatchedPhoneRef = useRef<string | null>(null);

  const onboardingIndex = ONBOARDING_STAGES.indexOf(stage);
  const showProgressBar = onboardingIndex !== -1;
  const availableExams = selectedStream === "medical" ? MEDICAL_EXAMS : ENGINEERING_EXAMS;
  const cleanPhone = mobileNumber.replace(/\D/g, "").slice(0, 10);
  const isPhoneValid = cleanPhone.length === 10;
  const isOtpComplete = otpDigits.every((digit) => digit.length === 1);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const authParam = params.get("auth");
    const errParam = params.get("google_error");

    const hydrateAuth = async () => {
      try {
        const res = await fetch("/api/auth/me");
        const data = (res.ok ? await res.json() : null) as {
          authenticated?: boolean;
          user?: AuthUserProfile | null;
        } | null;

        if (!active) return;

        if (errParam) {
          const messages: Record<string, string> = {
            not_configured:
              "Google OAuth is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to Backend/.env.",
            cancelled: "Google sign-in was cancelled.",
            backend_offline: "Backend FastAPI server is not reachable on port 8000.",
          };
          setGoogleError(messages[errParam] ?? "Google sign-in failed. Please try again.");
          window.history.replaceState({}, "", "/login");
        }

        if (!data?.authenticated || !data.user) return;
        const user = data.user;
        if (user.phone_verified && user.onboarding_completed) {
          if (authParam === "google") {
            window.history.replaceState({}, "", "/login");
          }
          syncStudentProfileFromAuthUser(user);
          resetProgressMemory();
          ensureDailyGoalInitialized(getLocalDateKey(), true);
          markLoginCelebration();
          preloadHighFiveAudio();
          router.replace("/practice");
          return;
        }

        if (user.name) setDisplayName(user.name);
        if (user.stream === "engineering" || user.stream === "medical") {
          setSelectedStream(user.stream);
        }
        if (user.class_level) setSelectedClass(user.class_level);
        if (user.exam_year) setSelectedYear(user.exam_year);
        if (Array.isArray(user.exams) && user.exams.length > 0) {
          setSelectedExams(user.exams);
        }
        if (authParam === "google") {
          window.history.replaceState({}, "", "/login");
          setAuthMethod("google");
          if (user.phone_verified && user.phone) {
            setMobileNumber(user.phone.slice(-10));
            setStage("stream");
          } else {
            setStage("mobile");
          }
        }
      } catch {
        if (!active) return;
        if (errParam) {
          setGoogleError("Google sign-in failed. Please try again.");
          window.history.replaceState({}, "", "/login");
        }
      }
    };

    void hydrateAuth();
    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    if (stage === "complete") {
      preloadHighFiveAudio();
    }
  }, [stage]);

  useEffect(() => {
    if (stage !== "mobile" || !isPhoneValid || resendSeconds <= 0) {
      return;
    }
    const timer = window.setTimeout(() => {
      setResendSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [stage, isPhoneValid, resendSeconds]);

  const dispatchSendOtp = async (phone: string) => {
    lastDispatchedPhoneRef.current = phone;
    setOtpDeliveryState("sending");
    setOtpStatusMessage(`Sending OTP to your WhatsApp (+91 ${phone})...`);
    setOtpError(null);

    try {
      const res = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, country_code: "91" }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        detail?: string;
      };

      if (lastDispatchedPhoneRef.current !== phone) return;

      if (!res.ok) {
        setOtpDeliveryState("error");
        setOtpStatusMessage(null);
        setOtpError(data.detail || "Unable to send OTP to WhatsApp right now.");
        setResendSeconds(0);
        return;
      }

      setOtpDeliveryState("sent");
      setOtpStatusMessage(data.message || `OTP is sent to your WhatsApp (+91 ${phone}).`);
      setOtpError(null);
      setResendSeconds(30);
    } catch {
      if (lastDispatchedPhoneRef.current !== phone) return;
      setOtpDeliveryState("error");
      setOtpStatusMessage(null);
      setOtpError("Could not reach the FastAPI backend. Please try again.");
      setResendSeconds(0);
    }
  };

  const verifyAndContinue = async () => {
    if (!isPhoneValid || !isOtpComplete || verifyingOtp) return;
    setVerifyingOtp(true);
    setOtpError(null);

    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: cleanPhone,
          country_code: "91",
          otp: otpDigits.join(""),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        verified?: boolean;
        detail?: string;
      };

      if (!res.ok || !data.verified) {
        setOtpError(data.detail || "Invalid OTP. Please check your WhatsApp and try again.");
        return;
      }

      setStage("stream");
    } catch {
      setOtpError("Could not verify OTP with the backend. Please try again.");
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handlePhoneChange = (rawValue: string) => {
    const nextPhone = rawValue.replace(/\D/g, "").slice(0, 10);
    const wasValid = cleanPhone.length === 10;
    const nextValid = nextPhone.length === 10;
    setMobileNumber(nextPhone);

    if (!nextValid) {
      lastDispatchedPhoneRef.current = null;
      setOtpDigits(["", "", "", "", "", ""]);
      setOtpDeliveryState("idle");
      setOtpStatusMessage(null);
      setOtpError(null);
      setResendSeconds(30);
      return;
    }

    if (!wasValid || nextPhone !== cleanPhone) {
      setOtpDigits(["", "", "", "", "", ""]);
      setResendSeconds(30);
      void dispatchSendOtp(nextPhone);
    }
  };

  const applyOtpChunk = (startIdx: number, rawDigits: string) => {
    const digits = rawDigits.replace(/\D/g, "");
    if (!digits) return;
    const targetStart = digits.length >= 6 ? 0 : startIdx;
    const next = [...otpDigits];
    let lastFilled = targetStart;
    for (let i = 0; i < digits.length && targetStart + i < 6; i++) {
      next[targetStart + i] = digits[i];
      lastFilled = targetStart + i;
    }
    setOtpDigits(next);
    setOtpError(null);
    const nextFocus = Math.min(5, lastFilled + (digits.length === 1 ? 1 : 0));
    otpInputRefs.current[nextFocus]?.focus();
  };

  const handleOtpChange = (index: number, rawValue: string) => {
    const digits = rawValue.replace(/\D/g, "");
    if (!digits) {
      const next = [...otpDigits];
      next[index] = "";
      setOtpDigits(next);
      setOtpError(null);
      return;
    }
    if (digits.length > 1) {
      applyOtpChunk(index, digits);
      return;
    }
    const next = [...otpDigits];
    next[index] = digits;
    setOtpDigits(next);
    setOtpError(null);
    if (index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace") {
      setOtpError(null);
      if (otpDigits[index]) {
        e.preventDefault();
        const next = [...otpDigits];
        next[index] = "";
        setOtpDigits(next);
      } else if (index > 0) {
        e.preventDefault();
        const next = [...otpDigits];
        next[index - 1] = "";
        setOtpDigits(next);
        otpInputRefs.current[index - 1]?.focus();
      }
      return;
    }
    if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault();
      otpInputRefs.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < 5) {
      e.preventDefault();
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpPaste = (index: number, e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "");
    if (!pasted) return;
    e.preventDefault();
    applyOtpChunk(index, pasted);
  };

  const handleBack = () => {
    switch (stage) {
      case "mobile":
        setStage("google");
        break;
      case "stream":
        setStage("mobile");
        break;
      case "classLevel":
        setStage("stream");
        break;
      case "examYear":
        setStage("classLevel");
        break;
      case "exams":
        setStage("examYear");
        break;
      case "name":
        setStage("exams");
        break;
      case "complete":
        setStage("name");
        break;
      default:
        break;
    }
  };

  const toggleExam = (examId: string) => {
    setSelectedExams((prev) =>
      prev.includes(examId) ? prev.filter((id) => id !== examId) : [...prev, examId]
    );
  };

  const handleStreamSelect = (stream: StreamId) => {
    setSelectedStream(stream);
    setSelectedExams([]);
  };

  const footerConfig: Partial<
    Record<
      FlowStage,
      {
        caption: string;
        label: string;
        disabled: boolean;
        onNext: () => void;
      }
    >
  > = {
    mobile: {
      caption: isPhoneValid ? "" : "Used only to keep your practice streak synced.",
      label: verifyingOtp ? "Verifying OTP..." : "Login with Mobile Number",
      disabled: !isPhoneValid || !isOtpComplete || verifyingOtp || otpDeliveryState === "sending",
      onNext: () => {
        void verifyAndContinue();
      },
    },
    stream: {
      caption: "You can update this in future from Profile section.",
      label: "Next",
      disabled: false,
      onNext: () => setStage("classLevel"),
    },
    classLevel: {
      caption: "You can update this in future from Profile section.",
      label: "Next",
      disabled: !selectedClass,
      onNext: () => setStage("examYear"),
    },
    examYear: {
      caption: "You can update this in future from Profile section.",
      label: "Next",
      disabled: !selectedYear,
      onNext: () => setStage("exams"),
    },
    exams: {
      caption: "You can update this in future from Profile section.",
      label: "Next",
      disabled: selectedExams.length === 0,
      onNext: () => setStage("name"),
    },
    name: {
      caption: "You can update this in future from Profile section.",
      label: savingProfile ? "Saving Profile..." : "Complete Profile",
      disabled: !displayName.trim() || savingProfile,
      onNext: () => {
        void (async () => {
          setSavingProfile(true);
          const trimmedName = displayName.trim();
          try {
            saveStudentProfile({
              name: trimmedName,
              stream: selectedStream,
              classLevel: selectedClass,
              examYear: selectedYear,
              exams: selectedExams,
            });
          } catch {
            // Ignore storage errors in restricted environments
          }
          try {
            await fetch("/api/auth/profile", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                name: trimmedName,
                stream: selectedStream,
                class_level: selectedClass,
                exam_year: selectedYear,
                exams: selectedExams,
              }),
            });
          } catch {
            // Keep onboarding working even if backend sync fails transiently
          } finally {
            resetProgressMemory();
            ensureDailyGoalInitialized(getLocalDateKey(), true);
            setSavingProfile(false);
          }
          setStage("complete");
        })();
      },
    },
  };

  const activeFooter = footerConfig[stage];

  return (
    <main
      data-testid="login-page"
      className="flex min-h-screen w-full justify-center bg-[#1d1d1d] text-white"
    >
      <div className="flex min-h-screen w-full max-w-[460px] flex-col px-5 pt-6 pb-10 sm:px-7 sm:pt-10 sm:pb-12">
        <div>
          {/* Top Header Bar: Clean Back Arrow + Optional Magenta Progress Bar */}
          <div className="flex items-center gap-4">
            {stage === "google" ? (
              <Link
                href="/"
                aria-label="Back to home"
                className="-ml-1.5 flex size-9 shrink-0 items-center justify-center rounded-full text-white/90 transition-colors hover:bg-white/10 hover:text-white"
              >
                <ArrowLeft className="size-5" />
              </Link>
            ) : (
              <button
                type="button"
                onClick={handleBack}
                aria-label="Go back"
                className="-ml-1.5 flex size-9 shrink-0 items-center justify-center rounded-full text-white/90 transition-colors hover:bg-white/10 hover:text-white"
              >
                <ArrowLeft className="size-5" />
              </button>
            )}

            {showProgressBar && (
              <div
                role="progressbar"
                aria-label="Onboarding progress"
                aria-valuenow={onboardingIndex + 1}
                aria-valuemin={1}
                aria-valuemax={ONBOARDING_STAGES.length}
                data-testid="onboarding-progress"
                className="grid flex-1 grid-cols-5 gap-1.5"
              >
                {ONBOARDING_STAGES.map((_, idx) => (
                  <span
                    key={idx}
                    data-active={idx <= onboardingIndex ? "true" : "false"}
                    className={cn(
                      "h-1.5 rounded-full transition-colors duration-300",
                      idx <= onboardingIndex ? "bg-[#e60099]" : "bg-white/15"
                    )}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Auth Step 1: Google Logo Center With Orbiting Official Exam Icons */}
          {stage === "google" && (
            <div className="mt-6 flex flex-col items-center sm:mt-10">
              {/* Orbiting Exam Logos Ring Around Centered Google Emblem */}
              <div
                data-testid="google-exam-orbit"
                className="relative flex size-[272px] items-center justify-center sm:size-[296px]"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-6 rounded-full border border-dashed border-white/15"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-14 rounded-full border border-white/12"
                />

                {/* Rotating Orbit Holding 7 Official Exam Logos */}
                <div className="animate-orbit-spin absolute inset-0">
                  {EXAM_LOGOS.map((exam, idx) => {
                    const angleRad = (idx / EXAM_LOGOS.length) * Math.PI * 2 - Math.PI / 2;
                    const radiusPct = 41;
                    const xPct = 50 + Math.cos(angleRad) * radiusPct;
                    const yPct = 50 + Math.sin(angleRad) * radiusPct;

                    return (
                      <div
                        key={exam.id}
                        style={{ left: `${xPct}%`, top: `${yPct}%` }}
                        className="absolute -translate-x-1/2 -translate-y-1/2"
                      >
                        <div className="animate-orbit-counter flex size-11 items-center justify-center overflow-hidden rounded-full bg-white p-1 shadow-none ring-1 ring-white/15 sm:size-12">
                          <Image
                            src={exam.logoSrc}
                            alt={exam.logoAlt}
                            width={36}
                            height={36}
                            unoptimized
                            className="size-full object-contain"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Centered Google Emblem Focal Badge */}
                <div className="relative z-10 flex size-16 items-center justify-center rounded-full bg-white shadow-none ring-1 ring-white/15 sm:size-18">
                  <svg className="size-8" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                </div>
              </div>

              <div className="mt-6 w-full space-y-2 text-left">
                <h1 className="text-[1.7rem] leading-[1.15] font-bold tracking-[-0.02em] text-white sm:text-[1.9rem]">
                  Sign in to {SITE_CONFIG.brand.name}
                </h1>
                <p className="text-sm leading-relaxed text-zinc-400">
                  Continue with Google to sync your mocks, Trick Bits, and rank streak.
                </p>
                {googleError && (
                  <p
                    role="alert"
                    data-testid="google-auth-error"
                    className="pt-1 text-[13px] text-rose-400"
                  >
                    {googleError}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Auth Step 2: Mobile Number Login */}
          {stage === "mobile" && (
            <div className="mt-8 space-y-6 sm:mt-10">
              <div className="space-y-1.5">
                <h1 className="text-[1.65rem] leading-[1.2] font-bold tracking-[-0.02em] text-white sm:text-[1.85rem]">
                  What&apos;s your mobile number?
                </h1>
                <p className="text-sm text-zinc-400">
                  Verify your mobile number to complete sign in.
                </p>
              </div>

              <div className="flex items-center gap-2.5">
                <span className="flex h-[52px] items-center rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-sm font-semibold text-white/90">
                  +91
                </span>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  value={cleanPhone}
                  onChange={(e) => handlePhoneChange(e.target.value)}
                  placeholder="Enter 10-digit number"
                  aria-label="Mobile number"
                  data-testid="mobile-number-input"
                  className="h-[52px] flex-1 rounded-xl border border-white/15 bg-white/[0.02] px-4 text-[15px] font-medium text-white outline-none placeholder:text-white/35 focus:border-[#e60099]"
                />
              </div>

              <div
                data-testid="otp-section"
                aria-hidden={!isPhoneValid}
                className={cn(
                  "grid transition-[grid-template-rows,opacity,transform,visibility] duration-400 ease-[cubic-bezier(0.22,1,0.36,1)]",
                  isPhoneValid
                    ? "visible translate-y-0 grid-rows-[1fr] opacity-100"
                    : "pointer-events-none invisible -translate-y-1.5 grid-rows-[0fr] opacity-0"
                )}
              >
                <div className="overflow-hidden">
                  <div className="space-y-3.5 rounded-2xl border border-white/10 bg-white/[0.025] p-4">
                    {/* Single Clean Brand Header */}
                    <div className="flex items-center gap-3 border-b border-white/10 pb-3">
                      <span className="relative flex size-6 shrink-0 items-center justify-center">
                        <ArcheryTargetSvg
                          idPrefix="otp-card-brand"
                          hasStruck
                          boardScale={0.55}
                          className="size-[58px] max-w-none shrink-0"
                        />
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white">{SITE_CONFIG.brand.name}</p>
                        <p className="text-[11px] text-zinc-400">{SITE_CONFIG.brand.tagline}</p>
                      </div>
                    </div>

                    {otpStatusMessage && (
                      <p
                        className={cn(
                          "text-[13px]",
                          otpDeliveryState === "sent" ? "text-emerald-400" : "text-zinc-300"
                        )}
                      >
                        {otpStatusMessage}
                      </p>
                    )}

                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="otp-input-0" className="font-medium text-zinc-400">
                        Enter 6-digit OTP
                      </label>
                      <button
                        type="button"
                        tabIndex={isPhoneValid ? 0 : -1}
                        disabled={
                          !isPhoneValid || resendSeconds > 0 || otpDeliveryState === "sending"
                        }
                        onClick={() => {
                          setOtpDigits(["", "", "", "", "", ""]);
                          setResendSeconds(30);
                          void dispatchSendOtp(cleanPhone);
                          otpInputRefs.current[0]?.focus();
                        }}
                        className={cn(
                          "font-medium transition-colors",
                          resendSeconds > 0 || otpDeliveryState === "sending"
                            ? "cursor-default text-zinc-500"
                            : "text-[#e60099] hover:text-[#ff33b8]"
                        )}
                      >
                        {resendSeconds > 0 ? `Resend in ${resendSeconds}s` : "Resend OTP"}
                      </button>
                    </div>

                    <div className="grid grid-cols-6 gap-2 sm:gap-2.5">
                      {otpDigits.map((digit, idx) => (
                        <input
                          key={idx}
                          id={idx === 0 ? "otp-input-0" : undefined}
                          ref={(el) => {
                            otpInputRefs.current[idx] = el;
                          }}
                          type="text"
                          inputMode="numeric"
                          autoComplete={idx === 0 ? "one-time-code" : "off"}
                          tabIndex={isPhoneValid ? 0 : -1}
                          disabled={!isPhoneValid}
                          maxLength={6}
                          value={digit}
                          onChange={(e) => handleOtpChange(idx, e.target.value)}
                          onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                          onPaste={(e) => handleOtpPaste(idx, e)}
                          aria-label={`OTP digit ${idx + 1}`}
                          data-testid={`otp-input-${idx}`}
                          className={cn(
                            "h-[50px] w-full rounded-xl border bg-white/[0.02] text-center text-lg font-semibold text-white transition-colors outline-none focus:border-[#e60099]",
                            digit ? "border-white/30" : "border-white/15"
                          )}
                        />
                      ))}
                    </div>

                    {otpError && (
                      <p role="alert" data-testid="otp-error" className="text-[13px] text-rose-400">
                        {otpError}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Onboarding Step 1: What are you preparing for? */}
          {stage === "stream" && (
            <div>
              <h1 className="mt-8 text-[1.65rem] leading-[1.2] font-bold tracking-[-0.02em] text-white sm:mt-10 sm:text-[1.85rem]">
                What are you preparing for?
              </h1>

              <div
                role="radiogroup"
                aria-label="Target exam stream"
                className="mt-6 space-y-3.5 sm:mt-7"
              >
                {STREAM_OPTIONS.map((option) => {
                  const selected = selectedStream === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => handleStreamSelect(option.id)}
                      className={cn(
                        "flex w-full items-center gap-3.5 rounded-xl border px-4 py-4 text-left transition-colors duration-200",
                        selected
                          ? "border-[#e60099] bg-[#e60099]/14"
                          : "border-white/12 bg-white/[0.02] hover:border-white/25 hover:bg-white/[0.04]"
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "flex size-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                          selected ? "border-[#e60099]" : "border-white/85"
                        )}
                      >
                        {selected && <span className="size-2.5 rounded-full bg-[#e60099]" />}
                      </span>
                      <span className="text-[15px] font-medium text-white">{option.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Onboarding Step 2: Which class are you in? */}
          {stage === "classLevel" && (
            <div>
              <h1 className="mt-8 text-[1.65rem] leading-[1.2] font-bold tracking-[-0.02em] text-white sm:mt-10 sm:text-[1.85rem]">
                Which class are you in?
              </h1>

              <div role="radiogroup" aria-label="Current class" className="mt-6 space-y-3 sm:mt-7">
                {CLASS_OPTIONS.map((label) => {
                  const selected = selectedClass === label;
                  return (
                    <button
                      key={label}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setSelectedClass(label)}
                      className={cn(
                        "flex w-full items-center rounded-xl border px-4 py-4 text-left text-[15px] font-medium transition-colors duration-200",
                        selected
                          ? "border-[#e60099] bg-[#e60099]/14 text-white"
                          : "border-white/12 bg-white/[0.02] text-white/95 hover:border-white/25 hover:bg-white/[0.04]"
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Onboarding Step 3: Exam year */}
          {stage === "examYear" && (
            <div>
              <h1 className="mt-8 text-[1.65rem] leading-[1.2] font-bold tracking-[-0.02em] text-white sm:mt-10 sm:text-[1.85rem]">
                In which year you are appearing for exam?
              </h1>

              <div role="radiogroup" aria-label="Exam year" className="mt-6 space-y-3 sm:mt-7">
                {YEAR_OPTIONS.map((year) => {
                  const selected = selectedYear === year;
                  return (
                    <button
                      key={year}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setSelectedYear(year)}
                      className={cn(
                        "flex w-full items-center rounded-xl border px-4 py-4 text-left text-[15px] font-medium transition-colors duration-200",
                        selected
                          ? "border-[#e60099] bg-[#e60099]/14 text-white"
                          : "border-white/12 bg-white/[0.02] text-white/95 hover:border-white/25 hover:bg-white/[0.04]"
                      )}
                    >
                      {year}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Onboarding Step 4: Pick exams (Official Logos Only + Crisp White & Grey Text) */}
          {stage === "exams" && (
            <div>
              <h1 className="mt-8 text-[1.65rem] leading-[1.2] font-bold tracking-[-0.02em] text-white sm:mt-10 sm:text-[1.85rem]">
                Pick the exams you&apos;re preparing for
              </h1>

              <div className="mt-6 grid grid-cols-3 gap-2.5 sm:gap-3">
                {availableExams.map((exam) => {
                  const selected = selectedExams.includes(exam.id);
                  return (
                    <button
                      key={exam.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleExam(exam.id)}
                      className={cn(
                        "flex min-h-[104px] flex-col items-start justify-between rounded-xl border p-3 text-left transition-colors duration-200 sm:min-h-[112px] sm:p-3.5",
                        selected
                          ? "border-[#e60099] bg-[#e60099]/14"
                          : "border-white/12 bg-white/[0.02] hover:border-white/25 hover:bg-white/[0.04]"
                      )}
                    >
                      <span className="flex size-10 items-center justify-center overflow-hidden rounded-full bg-white p-1.5 shadow-xs">
                        <Image
                          src={exam.logoSrc}
                          alt={exam.label}
                          width={32}
                          height={32}
                          unoptimized
                          className="size-full object-contain"
                        />
                      </span>
                      <div className="mt-2.5 w-full">
                        <p className="text-[12.5px] leading-tight font-semibold text-white sm:text-[13px]">
                          {exam.label}
                        </p>
                        <p className="mt-0.5 text-[10.5px] leading-tight text-zinc-400">
                          {exam.meta}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Onboarding Step 5: Name & Complete Profile */}
          {stage === "name" && (
            <div>
              <h1 className="mt-8 text-[1.65rem] leading-[1.2] font-bold tracking-[-0.02em] text-white sm:mt-10 sm:text-[1.85rem]">
                What&apos;s your name?
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                {authMethod === "google"
                  ? "We pulled this from your Google profile. Feel free to update it."
                  : "Enter your name so friends can spot you on leaderboards."}
              </p>

              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your name"
                aria-label="Full name"
                data-testid="onboarding-name-input"
                className="mt-6 h-[52px] w-full rounded-xl border border-white/15 bg-white/[0.02] px-4 text-[15px] font-medium text-white outline-none placeholder:text-white/35 focus:border-[#e60099]"
              />
            </div>
          )}

          {/* Done Confirmation: Interactive Hanging Lanyard Student ID Card */}
          {stage === "complete" && (
            <div className="-mt-6 flex flex-col items-center">
              <div
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  dragOriginRef.current = { x: e.clientX, y: e.clientY, moved: false };
                  setCardMotion((prev) => ({ ...prev, dragging: true }));
                }}
                onPointerMove={(e) => {
                  const origin = dragOriginRef.current;
                  if (!origin) return;
                  const rawDx = e.clientX - origin.x;
                  const rawDy = e.clientY - origin.y;
                  if (Math.abs(rawDx) > 4 || Math.abs(rawDy) > 4) {
                    origin.moved = true;
                  }
                  const dx = Math.max(-44, Math.min(44, rawDx));
                  const dy = Math.max(-24, Math.min(34, rawDy));
                  setCardMotion({
                    x: dx,
                    y: dy,
                    swingZ: -dx * 0.24,
                    tiltX: -dy * 0.2,
                    tiltY: dx * 0.24,
                    dragging: true,
                  });
                }}
                onPointerUp={(e) => {
                  const origin = dragOriginRef.current;
                  dragOriginRef.current = null;
                  if (origin && !origin.moved) {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const hitSide = e.clientX < rect.left + rect.width / 2 ? 1 : -1;
                    setCardMotion({
                      x: hitSide * 10,
                      y: 4,
                      swingZ: hitSide * 7,
                      tiltX: 4,
                      tiltY: -hitSide * 10,
                      dragging: false,
                    });
                    window.setTimeout(() => {
                      setCardMotion({
                        x: 0,
                        y: 0,
                        swingZ: 0,
                        tiltX: 0,
                        tiltY: 0,
                        dragging: false,
                      });
                    }, 180);
                    return;
                  }
                  setCardMotion({
                    x: 0,
                    y: 0,
                    swingZ: 0,
                    tiltX: 0,
                    tiltY: 0,
                    dragging: false,
                  });
                }}
                onPointerCancel={() => {
                  dragOriginRef.current = null;
                  setCardMotion({
                    x: 0,
                    y: 0,
                    swingZ: 0,
                    tiltX: 0,
                    tiltY: 0,
                    dragging: false,
                  });
                }}
                style={{
                  transformOrigin: "50% 0%",
                  transform: `perspective(900px) translate3d(${cardMotion.x}px, ${cardMotion.y}px, 0) rotateZ(${cardMotion.swingZ}deg) rotateX(${cardMotion.tiltX}deg) rotateY(${cardMotion.tiltY}deg)`,
                }}
                className={cn(
                  "flex w-full cursor-grab touch-none flex-col items-center will-change-transform select-none active:cursor-grabbing",
                  cardMotion.dragging
                    ? "transition-none"
                    : "transition-transform duration-700 ease-[cubic-bezier(0.34,1.56,0.64,1)]"
                )}
              >
                {/* Woven Black Lanyard + Silver Metallic Clasp & Swivel Ring */}
                <div className="flex flex-col items-center" aria-hidden="true">
                  <svg
                    viewBox="0 0 180 100"
                    className="h-[74px] w-[134px] sm:h-[86px] sm:w-[154px]"
                  >
                    <defs>
                      <linearGradient id="metalClip" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor="#94a3b8" />
                        <stop offset="45%" stopColor="#f1f5f9" />
                        <stop offset="100%" stopColor="#64748b" />
                      </linearGradient>
                    </defs>
                    <polygon points="50,0 74,0 90,62 74,62" fill="#09090b" />
                    <polygon points="106,0 130,0 106,62 90,62" fill="#18181b" />
                    <line
                      x1="54"
                      y1="0"
                      x2="78"
                      y2="62"
                      stroke="rgba(255,255,255,0.18)"
                      strokeWidth="1"
                      strokeDasharray="2 3"
                    />
                    <line
                      x1="126"
                      y1="0"
                      x2="102"
                      y2="62"
                      stroke="rgba(255,255,255,0.14)"
                      strokeWidth="1"
                      strokeDasharray="2 3"
                    />
                    <rect x="74" y="54" width="32" height="16" rx="3" fill="url(#metalClip)" />
                    <rect x="83" y="70" width="14" height="10" rx="2" fill="url(#metalClip)" />
                    <circle
                      cx="90"
                      cy="89"
                      r="9.5"
                      fill="none"
                      stroke="url(#metalClip)"
                      strokeWidth="3.5"
                    />
                  </svg>
                </div>

                {/* White Physical Student ID Card */}
                <div
                  data-testid="student-id-card"
                  className="-mt-3.5 w-full max-w-[292px] rounded-[24px] bg-white p-4 pb-5 text-zinc-950 shadow-[0_28px_64px_rgba(0,0,0,0.55)]"
                >
                  {/* Lanyard Slot Cutout */}
                  <div
                    aria-hidden="true"
                    className="mx-auto mb-3 h-2.5 w-14 rounded-full bg-[#1d1d1d]/90 ring-1 ring-zinc-300"
                  />

                  {/* Large Pastel Initial Block */}
                  <div className="flex h-[136px] w-full items-center justify-center rounded-[18px] bg-[#e2ea9b] sm:h-[148px]">
                    <span className="text-[4rem] leading-none font-normal tracking-tight text-zinc-950 select-none sm:text-[4.25rem]">
                      {getInitials(displayName)}
                    </span>
                  </div>

                  {/* Student Name & Handle */}
                  <div className="mt-3">
                    <h1 className="truncate text-[1.15rem] font-bold tracking-tight text-zinc-950">
                      {displayName.trim()}
                    </h1>
                    <p className="mt-0.5 truncate text-xs font-medium text-zinc-500">
                      {getHandle(displayName)} · Student
                    </p>
                  </div>

                  {/* 3-Column Info Strip: Class, Target Year, Engineering / Medical */}
                  <div className="mt-3.5 grid grid-cols-3 divide-x divide-zinc-200 border-t border-zinc-100 pt-3 text-center">
                    <div className="px-1">
                      <p className="truncate text-xs font-bold text-zinc-950 sm:text-[13px]">
                        {selectedClass || "Class 12"}
                      </p>
                      <p className="mt-0.5 text-[10.5px] text-zinc-500">Class</p>
                    </div>
                    <div className="px-1">
                      <p className="truncate text-xs font-bold text-zinc-950 sm:text-[13px]">
                        {selectedYear || "2027"}
                      </p>
                      <p className="mt-0.5 text-[10.5px] text-zinc-500">Target Year</p>
                    </div>
                    <div className="px-1">
                      <p className="truncate text-xs font-bold text-zinc-950 sm:text-[13px]">
                        {selectedStream === "medical" ? "Medical" : "Engineering"}
                      </p>
                      <p className="mt-0.5 text-[10.5px] text-zinc-500">Stream</p>
                    </div>
                  </div>

                  {/* Black NFC Student Pass Pill */}
                  <div className="mt-3.5 flex w-full items-center justify-center gap-2 rounded-full bg-zinc-950 py-2.5 text-xs font-semibold text-white">
                    <Wifi className="size-3.5 rotate-90" />
                    <span>
                      {selectedExams.length || 1} Target{" "}
                      {selectedExams.length === 1 ? "Exam" : "Exams"}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* CTA Controls */}
        {stage === "google" && (
          <div className="pt-7 sm:pt-8">
            <a
              href="/api/auth/google/login"
              data-testid="continue-google-btn"
              onClick={() => setGoogleError(null)}
              className="block w-full rounded-full bg-[#e60099] py-3.5 text-center text-[15px] font-semibold text-white transition-colors hover:bg-[#cc0088] active:scale-[0.99]"
            >
              Login with Google
            </a>
          </div>
        )}

        {activeFooter && (
          <div className="space-y-3.5 pt-7 sm:pt-8">
            {activeFooter.caption && (
              <p className="text-[13px] text-zinc-400">{activeFooter.caption}</p>
            )}
            <button
              type="button"
              disabled={activeFooter.disabled}
              onClick={activeFooter.onNext}
              className={cn(
                "w-full rounded-full py-3.5 text-[15px] font-semibold transition-colors",
                activeFooter.disabled
                  ? "cursor-not-allowed bg-[#e60099]/25 text-white/35"
                  : "bg-[#e60099] text-white hover:bg-[#cc0088] active:scale-[0.99]"
              )}
            >
              {activeFooter.label}
            </button>
          </div>
        )}

        {stage === "complete" && (
          <div className="pt-6">
            <Link
              href="/practice"
              onClick={() => {
                markLoginCelebration();
                preloadHighFiveAudio();
              }}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-[#e60099] py-3.5 text-[15px] font-semibold text-white transition-colors hover:bg-[#cc0088]"
            >
              <span>Start Practicing</span>
              <ArrowUpRight className="size-4" />
            </Link>
          </div>
        )}
      </div>
    </main>
  );
}
