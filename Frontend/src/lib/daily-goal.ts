import {
  fetchProgressFromDb,
  getDailyGoalMemorySnapshot,
  saveDailyGoalTargetToDb,
  subscribeProgressStore,
  type DailyGoalStateSnapshot,
} from "@/lib/progress-db-store";

export type MascotMood = "hepi" | "sadie" | "angie" | "exie";

export const DAILY_GOAL_TARGET = 30;
export const DAILY_GOAL_CHANGE_EVENT = "practice-daily-goal-change";

export type DailyGoalState = DailyGoalStateSnapshot;

export interface DailyGoalView {
  mood: MascotMood;
  solvedToday: number;
  dailyGoal: number;
  daysInactive: number;
  progressPct: number;
}

/**
 * Formats a Date into a local calendar key (`YYYY-MM-DD`).
 */
export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Returns whole calendar days elapsed between two `YYYY-MM-DD` date keys.
 */
export function diffCalendarDays(fromDateKey: string, toDateKey: string): number {
  const [fy, fm, fd] = fromDateKey.split("-").map(Number);
  const [ty, tm, td] = toDateKey.split("-").map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 0;

  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.floor((toUtc - fromUtc) / 86_400_000);
}

/**
 * Derives the daily goal mascot mood and progress view:
 * - First login day (0 days missed) or <50% solved today: `hepi`
 * - Next day with 0 solved: `sadie`
 * - 2+ consecutive days with 0 solved: `angie`
 * - Solved >= 50% of today's daily goal: `exie`
 */
export function computeDailyGoalView(
  state: DailyGoalState | null,
  todayKey: string | null = null
): DailyGoalView {
  const dailyGoal = Math.max(1, state?.dailyGoal || DAILY_GOAL_TARGET);

  if (!state || !todayKey) {
    return {
      mood: "hepi",
      solvedToday: 0,
      dailyGoal,
      daysInactive: 0,
      progressPct: 0,
    };
  }

  const solvedToday = state.currentDate === todayKey ? Math.max(0, state.solvedToday) : 0;
  const progressPct = Math.min(100, Math.round((solvedToday / dailyGoal) * 100));
  const halfGoal = Math.ceil(dailyGoal / 2);

  if (solvedToday >= halfGoal) {
    return { mood: "exie", solvedToday, dailyGoal, daysInactive: 0, progressPct };
  }

  if (solvedToday > 0) {
    return { mood: "hepi", solvedToday, dailyGoal, daysInactive: 0, progressPct };
  }

  const baselineDate = state.lastActiveDate || state.firstLoginDate || todayKey;
  const daysInactive = Math.max(0, diffCalendarDays(baselineDate, todayKey));

  if (daysInactive >= 2) {
    return { mood: "angie", solvedToday, dailyGoal, daysInactive, progressPct };
  }
  if (daysInactive === 1) {
    return { mood: "sadie", solvedToday, dailyGoal, daysInactive, progressPct };
  }

  return { mood: "hepi", solvedToday, dailyGoal, daysInactive: 0, progressPct };
}

const EXAM_TARGET_DATES: Record<string, { month: number; day: number; monthShort: string }> = {
  "jee-main": { month: 1, day: 20, monthShort: "Jan" },
  "jee-adv": { month: 5, day: 23, monthShort: "May" },
  "neet-ug": { month: 5, day: 2, monthShort: "May" },
  bitsat: { month: 5, day: 18, monthShort: "May" },
  "mht-cet": { month: 4, day: 19, monthShort: "Apr" },
  kcet: { month: 4, day: 16, monthShort: "Apr" },
  "ts-eamcet": { month: 5, day: 2, monthShort: "May" },
  "ap-eamcet": { month: 5, day: 19, monthShort: "May" },
  viteee: { month: 4, day: 24, monthShort: "Apr" },
  comedk: { month: 5, day: 10, monthShort: "May" },
  nda: { month: 4, day: 13, monthShort: "Apr" },
  wbjee: { month: 4, day: 27, monthShort: "Apr" },
  met: { month: 4, day: 18, monthShort: "Apr" },
  iat: { month: 5, day: 25, monthShort: "May" },
  nest: { month: 6, day: 14, monthShort: "Jun" },
};

const MONTH_SHORT_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export interface ExamAttemptDateOption {
  dateKey: string;
  monthShort: string;
  day: number;
}

export interface ExamAttemptGroup {
  title: string;
  options: ExamAttemptDateOption[];
}

function buildDateOption(year: string, month: number, day: number): ExamAttemptDateOption {
  const monthShort = MONTH_SHORT_NAMES[month - 1] ?? "Jan";
  const dateKey = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { dateKey, monthShort, day };
}

/**
 * Returns selectable exam attempt date groups for the "Select Your Exam Date" modal.
 */
export function getExamAttemptGroups(examId: string, examYear: string): ExamAttemptGroup[] {
  const numericYear = Number.parseInt(examYear, 10);
  const safeYear =
    Number.isFinite(numericYear) && numericYear >= 2026 ? String(numericYear) : "2027";

  if (examId === "jee-main") {
    return [
      {
        title: "January Attempt",
        options: [20, 21, 22, 23, 24, 28].map((day) => buildDateOption(safeYear, 1, day)),
      },
      {
        title: "April Attempt",
        options: [2, 3, 4, 7, 8, 9].map((day) => buildDateOption(safeYear, 4, day)),
      },
    ];
  }

  if (examId === "bitsat") {
    return [
      {
        title: "Session 1",
        options: [18, 19, 20, 21, 22].map((day) => buildDateOption(safeYear, 5, day)),
      },
      {
        title: "Session 2",
        options: [22, 23, 24, 25, 26].map((day) => buildDateOption(safeYear, 6, day)),
      },
    ];
  }

  const base = EXAM_TARGET_DATES[examId] ?? { month: 1, day: 20, monthShort: "Jan" };
  return [
    {
      title: "Available Exam Dates",
      options: [0, 1, 2, 3].map((offset) =>
        buildDateOption(safeYear, base.month, base.day + offset)
      ),
    },
  ];
}

/**
 * Computes the formatted exam date and remaining calendar days for the countdown card.
 */
export function getExamCountdown(
  examId: string,
  examYear: string,
  todayKey: string | null,
  customDateKey?: string
): {
  targetYear: string;
  dateKey: string;
  dateLabel: string;
  shortDate: string;
  daysLeft: number | null;
} {
  const numericYear = Number.parseInt(examYear, 10);
  const defaultYear =
    Number.isFinite(numericYear) && numericYear >= 2026 ? String(numericYear) : "2027";
  const schedule = EXAM_TARGET_DATES[examId] ?? { month: 1, day: 20, monthShort: "Jan" };

  let targetYear = defaultYear;
  let month = schedule.month;
  let day = schedule.day;
  let monthShort = schedule.monthShort;

  if (customDateKey) {
    const [cy, cm, cd] = customDateKey.split("-").map(Number);
    if (cy && cm >= 1 && cm <= 12 && cd >= 1 && cd <= 31) {
      targetYear = String(cy);
      month = cm;
      day = cd;
      monthShort = MONTH_SHORT_NAMES[cm - 1];
    }
  }

  const dateKey = `${targetYear}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const dateLabel = `${monthShort} ${day}, ${targetYear}`;
  const shortDate = `${day} ${monthShort}`;

  if (!todayKey) {
    return { targetYear, dateKey, dateLabel, shortDate, daysLeft: null };
  }

  const daysLeft = Math.max(0, diffCalendarDays(todayKey, dateKey));
  return { targetYear, dateKey, dateLabel, shortDate, daysLeft };
}

/**
 * Persists a new daily question goal target to the database.
 */
export function saveDailyGoalTarget(nextGoal: number, todayKey: string): void {
  void saveDailyGoalTargetToDb(nextGoal, todayKey);
}

export function subscribeDailyGoal(callback: () => void) {
  return subscribeProgressStore(callback);
}

export function getDailyGoalSnapshot(): DailyGoalState | null {
  return getDailyGoalMemorySnapshot();
}

export function getServerDailyGoalSnapshot(): DailyGoalState | null {
  return null;
}

const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export interface WeekDayCell {
  label: string;
  letter: string;
  dayNumber: number;
  dateKey: string;
  solved: number | null;
  isToday: boolean;
}

/**
 * Builds the Monday-through-Sunday week strip containing `todayKey`.
 */
export function getWeekStrip(
  todayKey: string | null,
  state: DailyGoalState | null,
  todaySolved: number
): WeekDayCell[] {
  if (!todayKey) {
    return WEEKDAY_SHORT.map((label, idx) => ({
      label,
      letter: label.charAt(0),
      dayNumber: 21 + idx,
      dateKey: `placeholder-${idx}`,
      solved: null,
      isToday: false,
    }));
  }

  const [y, m, d] = todayKey.split("-").map(Number);
  const currentUtc = new Date(Date.UTC(y, m - 1, d));
  const mondayOffset = (currentUtc.getUTCDay() + 6) % 7;
  const mondayUtc = new Date(currentUtc.getTime() - mondayOffset * 86_400_000);

  return WEEKDAY_SHORT.map((label, idx) => {
    const cellDate = new Date(mondayUtc.getTime() + idx * 86_400_000);
    const cy = cellDate.getUTCFullYear();
    const cm = String(cellDate.getUTCMonth() + 1).padStart(2, "0");
    const dayNum = cellDate.getUTCDate();
    const cd = String(dayNum).padStart(2, "0");
    const dateKey = `${cy}-${cm}-${cd}`;
    const isToday = dateKey === todayKey;

    let solved: number | null = null;
    if (isToday) {
      solved = todaySolved > 0 ? todaySolved : null;
    } else if (state?.history && dateKey in state.history) {
      solved = state.history[dateKey] > 0 ? state.history[dateKey] : null;
    }

    return {
      label,
      letter: label.charAt(0),
      dayNumber: dayNum,
      dateKey,
      solved,
      isToday,
    };
  });
}

export interface MonthCalendarDay {
  day: number;
  dateKey: string;
  solved: number;
  isToday: boolean;
}

/**
 * Builds a Monday-first calendar matrix for the given year & 0-indexed month.
 */
export function getMonthCalendarData(
  year: number,
  monthIndex: number,
  todayKey: string | null,
  state: DailyGoalState | null,
  todaySolved: number
): {
  title: string;
  leadingEmpty: number;
  days: MonthCalendarDay[];
  totalSolved: number;
} {
  const shortMonth = MONTH_SHORT_NAMES[monthIndex] ?? "Dec";
  const shortYear = String(year).slice(-2);
  const title = `${shortMonth}'${shortYear}`;

  const firstDayUtc = new Date(Date.UTC(year, monthIndex, 1));
  const leadingEmpty = (firstDayUtc.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();

  let totalSolved = 0;
  const days: MonthCalendarDay[] = [];

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dateKey = `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const isToday = dateKey === todayKey;
    const histVal = state?.history?.[dateKey] ?? 0;
    const solved = isToday ? Math.max(todaySolved, histVal) : histVal;
    totalSolved += solved;
    days.push({ day, dateKey, solved, isToday });
  }

  return { title, leadingEmpty, days, totalSolved };
}

/**
 * Calculates consecutive completed/active goal days ending today or yesterday.
 */
export function computeGoalStreakDays(
  todayKey: string | null,
  state: DailyGoalState | null,
  todaySolved: number
): number {
  if (!todayKey || !state) return 0;
  const history = state.history ?? {};
  const [y, m, d] = todayKey.split("-").map(Number);
  const todayUtc = Date.UTC(y, m - 1, d);

  let streak = 0;
  let offset = todaySolved > 0 ? 0 : 1;
  while (offset < 365) {
    const dt = new Date(todayUtc - offset * 86_400_000);
    const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
    const count = key === todayKey ? Math.max(todaySolved, history[key] ?? 0) : (history[key] ?? 0);
    if (count > 0) {
      streak += 1;
      offset += 1;
    } else {
      break;
    }
  }
  return Math.max(state.streakDays ?? 0, streak);
}

/**
 * Hydrates daily goal, coins, and streak from the backend database.
 */
export function ensureDailyGoalInitialized(
  todayKey: string = getLocalDateKey(),
  force = false
): void {
  void fetchProgressFromDb(todayKey, force);
}
