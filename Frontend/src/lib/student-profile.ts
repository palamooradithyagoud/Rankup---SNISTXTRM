import { PRACTICE_PROFILE_STORAGE_KEY, type PracticeStudentProfile } from "@/data/exams";
import { resetProgressMemory } from "@/lib/progress-db-store";
import {
  playReactionSound,
  preloadAllQuestionReactions,
  preloadReactionKind,
  stopReactionAudio,
} from "@/lib/reaction-media";

export const PROFILE_CHANGE_EVENT = "practice-profile-change";

const DEFAULT_STUDENT_PROFILE: PracticeStudentProfile = {
  name: "Practice Student",
  stream: "engineering",
  classLevel: "Class 12",
  examYear: "2027",
  exams: ["jee-main"],
};

let cachedRawProfile: string | null = null;
let cachedParsedProfile: PracticeStudentProfile | null = null;

export function subscribeProfile(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(PROFILE_CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(PROFILE_CHANGE_EVENT, callback);
  };
}

export function getProfileSnapshot(): PracticeStudentProfile | null {
  try {
    const raw = window.localStorage.getItem(PRACTICE_PROFILE_STORAGE_KEY);
    if (raw === cachedRawProfile) return cachedParsedProfile;
    cachedRawProfile = raw;
    cachedParsedProfile = raw ? (JSON.parse(raw) as PracticeStudentProfile) : null;
    return cachedParsedProfile;
  } catch {
    return null;
  }
}

export function getServerProfileSnapshot(): PracticeStudentProfile | null {
  return null;
}

export function getResolvedProfile(profile: PracticeStudentProfile | null): PracticeStudentProfile {
  return {
    name: profile?.name?.trim() || DEFAULT_STUDENT_PROFILE.name,
    stream: profile?.stream || DEFAULT_STUDENT_PROFILE.stream,
    classLevel: profile?.classLevel || DEFAULT_STUDENT_PROFILE.classLevel,
    examYear: profile?.examYear || DEFAULT_STUDENT_PROFILE.examYear,
    exams: profile?.exams?.length ? profile.exams : DEFAULT_STUDENT_PROFILE.exams,
    examDates: profile?.examDates ?? {},
  };
}

export interface AuthUserProfile {
  name?: string | null;
  stream?: string | null;
  class_level?: string | null;
  exam_year?: string | null;
  exams?: string[] | null;
  phone?: string | null;
  phone_verified?: boolean;
  onboarding_completed?: boolean;
}

export function saveStudentProfile(nextProfile: PracticeStudentProfile): void {
  try {
    window.localStorage.setItem(PRACTICE_PROFILE_STORAGE_KEY, JSON.stringify(nextProfile));
    window.dispatchEvent(new Event(PROFILE_CHANGE_EVENT));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function syncStudentProfileFromAuthUser(user: AuthUserProfile): void {
  const existing = getProfileSnapshot();
  saveStudentProfile({
    name: user.name?.trim() || existing?.name || DEFAULT_STUDENT_PROFILE.name,
    stream:
      user.stream === "engineering" || user.stream === "medical"
        ? user.stream
        : (existing?.stream ?? DEFAULT_STUDENT_PROFILE.stream),
    classLevel:
      user.class_level?.trim() || existing?.classLevel || DEFAULT_STUDENT_PROFILE.classLevel,
    examYear: user.exam_year?.trim() || existing?.examYear || DEFAULT_STUDENT_PROFILE.examYear,
    exams:
      Array.isArray(user.exams) && user.exams.length > 0
        ? user.exams
        : (existing?.exams ?? DEFAULT_STUDENT_PROFILE.exams),
    examDates: existing?.examDates ?? {},
  });
}

export const LOGIN_CELEBRATION_STORAGE_KEY = "rankup_login_celebration";
export const LOGIN_CELEBRATION_COOKIE_NAME = "rankup_welcome_fx";

export function markLoginCelebration(): void {
  try {
    window.sessionStorage.setItem(LOGIN_CELEBRATION_STORAGE_KEY, "1");
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function hasLoginCelebration(): boolean {
  try {
    if (window.sessionStorage.getItem(LOGIN_CELEBRATION_STORAGE_KEY) === "1") {
      return true;
    }
  } catch {
    // Ignore storage errors in restricted environments
  }

  try {
    const prefix = `${LOGIN_CELEBRATION_COOKIE_NAME}=`;
    return document.cookie.split(";").some((part) => part.trim().startsWith(prefix));
  } catch {
    return false;
  }
}

export function clearLoginCelebration(): void {
  try {
    window.sessionStorage.removeItem(LOGIN_CELEBRATION_STORAGE_KEY);
  } catch {
    // Ignore storage errors in restricted environments
  }

  try {
    document.cookie = `${LOGIN_CELEBRATION_COOKIE_NAME}=; path=/; max-age=0; samesite=lax`;
  } catch {
    // Ignore cookie errors in restricted environments
  }
}

export function preloadHighFiveAudio(): void {
  preloadReactionKind("highFive");
}

export function stopHighFiveAudio(): void {
  stopReactionAudio("highFive");
}

export function preloadReactionAudio(): void {
  preloadAllQuestionReactions();
}

export function playHighFiveAudio(): void {
  playReactionSound("highFive", true);
}

export function playHepiStreakAudio(): void {
  playReactionSound("streak", true);
}

export function playCorrectAnswerAudio(): void {
  playReactionSound("correct", true);
}

export function playWrongAnswerAudio(): void {
  playReactionSound("wrong", true);
}

export function playAngieOnFireAudio(): void {
  playReactionSound("angieFire", true);
}

export function playSadieBlownKissAudio(): void {
  playReactionSound("sadieKiss", true);
}

export function playHepiLiftOffAudio(): void {
  playReactionSound("hepiLiftOff", true);
}

export function preloadHepiCoinsAudio(): void {
  preloadReactionKind("hepiCoins");
}

export function playHepiCoinsAudio(): void {
  playReactionSound("hepiCoins", true);
}

export function stopHepiCoinsAudio(): void {
  stopReactionAudio("hepiCoins");
}

export function clearStudentProfile(): void {
  resetProgressMemory();
  try {
    window.localStorage.removeItem(PRACTICE_PROFILE_STORAGE_KEY);
    cachedRawProfile = null;
    cachedParsedProfile = null;
    window.dispatchEvent(new Event(PROFILE_CHANGE_EVENT));
  } catch {
    // Ignore storage errors in restricted environments
  }
}
