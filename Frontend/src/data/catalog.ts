import type {
  CapabilitiesResponse,
  CapabilityCategory,
  CapabilityItem,
  CapabilitySort,
  PlatformMetrics,
  WaitlistSubmissionRecord,
} from "@/types/landing";
import type { WaitlistFormValues } from "@/lib/validations/waitlist";

export const CAPABILITIES_CATALOG: CapabilityItem[] = [
  {
    id: "cap-01",
    slug: "jee-main-mocks",
    title: "JEE Main Full Mocks",
    category: "mocks",
    summary:
      "Timed NTA-pattern mock tests across Physics, Chemistry, and Maths with instant score breakdowns.",
    highlightMetric: "90 Qs · 180 min",
    targetScore: 10.0,
    latencyLabel: "90 Qs",
    tags: ["JEE Main", "Mock Test", "Full Length"],
    iconName: "Target",
    featuredRank: 1,
  },
  {
    id: "cap-02",
    slug: "mistake-review",
    title: "Mistake Log Review",
    category: "rooms",
    summary:
      "Take mock tests, review your mistakes, and practice the exact weak topics you missed.",
    highlightMetric: "Weak topic drills",
    targetScore: 9.9,
    latencyLabel: "JEE · NEET",
    tags: ["Error Log", "Revision", "Accuracy"],
    iconName: "BookOpen",
    featuredRank: 2,
  },
  {
    id: "cap-03",
    slug: "trick-bits",
    title: "60-Sec Trick Bits",
    category: "tricks",
    summary:
      "Watch crisp 60-second Trick Bits, shortcut derivations, and smart elimination patterns for speed.",
    highlightMetric: "2x solve speed",
    targetScore: 9.8,
    latencyLabel: "60 sec",
    tags: ["Trick Bits", "Shortcuts", "Calculus"],
    iconName: "Zap",
    featuredRank: 3,
  },
  {
    id: "cap-04",
    slug: "live-study-rooms",
    title: "Live Study Rooms",
    category: "rooms",
    summary:
      "Solve timed sets together with friends and stay accountable on every daily practice streak.",
    highlightMetric: "Group practice",
    targetScore: 9.8,
    latencyLabel: "Friends",
    tags: ["Study Room", "Live Practice", "Peers"],
    iconName: "Users",
    featuredRank: 4,
  },
  {
    id: "cap-05",
    slug: "speed-leaderboard",
    title: "Leaderboard & Streaks",
    category: "ranks",
    summary:
      "Climb weekly XP rankings, protect daily study streaks, and race top contenders across exams.",
    highlightMetric: "Top 3 Podium",
    targetScore: 9.7,
    latencyLabel: "Top 3",
    tags: ["XP", "Streaks", "Rankings"],
    iconName: "Trophy",
    featuredRank: 5,
  },
  {
    id: "cap-06",
    slug: "jee-adv-paper",
    title: "JEE Advanced Sets",
    category: "mocks",
    summary:
      "Multi-correct, integer, and matrix-match problem sets modelled closely on Paper 1 and Paper 2.",
    highlightMetric: "Paper 1 & 2",
    targetScore: 9.7,
    latencyLabel: "Advanced",
    tags: ["JEE Adv", "Physics", "Chemistry"],
    iconName: "CheckCircle2",
    featuredRank: 6,
  },
  {
    id: "cap-07",
    slug: "neet-ug-mocks",
    title: "NEET UG NCERT Drills",
    category: "mocks",
    summary:
      "Line-by-line NCERT Biology, Organic Chemistry, and Physics numericals timed to 200 minutes.",
    highlightMetric: "200 Qs · 720 Marks",
    targetScore: 9.6,
    latencyLabel: "720 Marks",
    tags: ["NEET UG", "Biology", "NCERT"],
    iconName: "Clock",
    featuredRank: 7,
  },
  {
    id: "cap-08",
    slug: "dimensional-shortcuts",
    title: "Formula & Unit Hacks",
    category: "tricks",
    summary:
      "Eliminate wrong MCQs in seconds using boundary checks, symmetry rules, and unit analysis.",
    highlightMetric: "15 sec checks",
    targetScore: 9.6,
    latencyLabel: "BITSAT · VIT",
    tags: ["BITSAT", "VITEEE", "EAMCET"],
    iconName: "Flame",
    featuredRank: 8,
  },
  {
    id: "cap-09",
    slug: "accuracy-analytics",
    title: "Subject Accuracy Split",
    category: "ranks",
    summary:
      "See time spent per question alongside negative marking impact across Physics, Chemistry, and Maths.",
    highlightMetric: "Per-topic split",
    targetScore: 9.5,
    latencyLabel: "Analytics",
    tags: ["Time/Q", "Score", "Topics"],
    iconName: "BarChart3",
    featuredRank: 9,
  },
];

// Session-scoped in-memory waitlist store (seeded with realistic early cohort count)
const SEED_WAITLIST_COUNT = 142;
const waitlistEntries: WaitlistSubmissionRecord[] = [];

export function getWaitlistCount(): number {
  return SEED_WAITLIST_COUNT + waitlistEntries.length;
}

export function addWaitlistEntry(input: WaitlistFormValues): {
  record: WaitlistSubmissionRecord;
  alreadyRegistered: boolean;
} {
  const normalizedEmail = input.workEmail.trim().toLowerCase();
  const existing = waitlistEntries.find(
    (entry) => entry.workEmail.toLowerCase() === normalizedEmail
  );

  if (existing) {
    return { record: existing, alreadyRegistered: true };
  }

  const spotNumber = SEED_WAITLIST_COUNT + waitlistEntries.length + 1;
  const record: WaitlistSubmissionRecord = {
    id: `wl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    fullName: input.fullName,
    workEmail: normalizedEmail,
    company: input.company,
    teamSize: input.teamSize,
    primaryGoal: input.primaryGoal,
    submittedAt: new Date().toISOString(),
    spotNumber,
  };

  waitlistEntries.push(record);
  return { record, alreadyRegistered: false };
}

export function getPlatformMetrics(
  fetchedVia: PlatformMetrics["fetchedVia"] = "server-fallback"
): PlatformMetrics {
  return {
    uptimeSla: "99.98%",
    medianLatencyMs: 14,
    bullseyeAccuracy: "10 / 10",
    earlyAccessTeams: getWaitlistCount(),
    targetRelease: "Q1 Cohort",
    fetchedVia,
    sampledAt: new Date().toISOString(),
  };
}

export function queryCapabilities({
  category = "all",
  q = "",
  sort = "featured",
  page = 1,
  pageSize = 6,
}: {
  category?: CapabilityCategory;
  q?: string;
  sort?: CapabilitySort;
  page?: number;
  pageSize?: number;
}): CapabilitiesResponse {
  const normalizedQuery = q.trim().toLowerCase();

  // Compute category counts matching the active search string so tabs reflect live matches
  const searchMatched = CAPABILITIES_CATALOG.filter((item) => {
    if (!normalizedQuery) return true;
    const haystack = [item.title, item.summary, item.category, ...item.tags]
      .join(" ")
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  });

  const categoryCounts: Record<CapabilityCategory, number> = {
    all: searchMatched.length,
    mocks: 0,
    tricks: 0,
    rooms: 0,
    ranks: 0,
  };

  for (const item of searchMatched) {
    categoryCounts[item.category] += 1;
  }

  const filtered =
    category === "all" ? searchMatched : searchMatched.filter((item) => item.category === category);

  const sorted = [...filtered].sort((a, b) => {
    if (sort === "score") {
      return b.targetScore - a.targetScore || a.featuredRank - b.featuredRank;
    }
    if (sort === "title") {
      return a.title.localeCompare(b.title);
    }
    return a.featuredRank - b.featuredRank;
  });

  const safePageSize = Math.max(1, Math.min(12, pageSize));
  const total = sorted.length;
  const totalPages = Math.max(1, Math.ceil(total / safePageSize));
  const safePage = Math.max(1, Math.min(totalPages, page));
  const start = (safePage - 1) * safePageSize;
  const items = sorted.slice(start, start + safePageSize);

  return {
    items,
    total,
    page: safePage,
    pageSize: safePageSize,
    totalPages,
    categoryCounts,
    fetchedAt: new Date().toISOString(),
  };
}
