export type CapabilityCategory = "all" | "mocks" | "tricks" | "rooms" | "ranks";

export type CapabilitySort = "featured" | "score" | "title";

export interface CapabilityItem {
  id: string;
  slug: string;
  title: string;
  category: Exclude<CapabilityCategory, "all">;
  summary: string;
  highlightMetric: string;
  targetScore: number;
  latencyLabel: string;
  tags: string[];
  iconName:
    | "Target"
    | "Zap"
    | "BarChart3"
    | "BookOpen"
    | "Users"
    | "Trophy"
    | "Flame"
    | "Clock"
    | "CheckCircle2";
  featuredRank: number;
}

export interface CapabilitiesResponse {
  items: CapabilityItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  categoryCounts: Record<CapabilityCategory, number>;
  fetchedAt: string;
}

export interface PlatformMetrics {
  uptimeSla: string;
  medianLatencyMs: number;
  bullseyeAccuracy: string;
  earlyAccessTeams: number;
  targetRelease: string;
  fetchedVia: "server-fetch" | "server-fallback";
  sampledAt: string;
}

export interface WaitlistSubmissionRecord {
  id: string;
  fullName: string;
  workEmail: string;
  company: string;
  teamSize: string;
  primaryGoal: string;
  submittedAt: string;
  spotNumber: number;
}

export interface ExamLogoItem {
  id: string;
  name: string;
  subtitle: string;
  badges: [string, string];
  logoSrc: string;
  logoAlt: string;
}
