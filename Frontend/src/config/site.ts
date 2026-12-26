/**
 * Centralized brand and copy configuration.
 * Since the final product name is still undecided, update `brand` here
 * to rebrand the entire landing page, metadata, loader, and footer in one place.
 */
export const SITE_CONFIG = {
  brand: {
    name: "Rank Up",
    badge: "Early Access",
    shortMark: "10",
    tagline: "Learn From Anywhere, Practice From Here.",
    domainHint: "rankup.dev",
    copyrightYear: 2026,
  },
  metadata: {
    title: "Rank Up — Precision Product Platform (Early Access)",
    description:
      "Modular Next.js landing experience built for precision teams. White, magenta, and purple design system with interactive capability explorer and early access waitlist.",
  },
  navLinks: [
    { label: "Explore", href: "#explore" },
    { label: "Community", href: "#waitlist" },
    { label: "Products", href: "#explore" },
    { label: "Resources", href: "#stack" },
    { label: "Pricing", href: "#waitlist" },
  ],
  hero: {
    headlineLine1: "First Personalized",
    headlineLine2: "Practicing Platform.",
  },
  pillars: [
    {
      title: "Zero-Noise Execution",
      description:
        "Every workflow removes intermediate drag so teams move straight from intent to measurable outcome.",
      metric: "< 18ms response",
      accent: "magenta" as const,
    },
    {
      title: "Composable Architecture",
      description:
        "Typed API contracts, URL-synced views, and modular UI primitives ready to scale as the product evolves.",
      metric: "100% TypeScript",
      accent: "purple" as const,
    },
    {
      title: "Live Signal Telemetry",
      description:
        "Server-streamed benchmarks paired with instant client queries keep stakeholders aligned on what matters.",
      metric: "99.98% uptime",
      accent: "magenta" as const,
    },
    {
      title: "Brand-Agnostic Core",
      description:
        "Swap the working title, copy, and product modules from a single configuration file once naming locks in.",
      metric: "1-file rebrand",
      accent: "purple" as const,
    },
  ],
  faqs: [
    {
      question: "Why does the brand say Codename: Ten (Name TBD)?",
      answer:
        "Our final product name is still being finalized. Every reference to the brand name, tagline, and metadata pulls from src/config/site.ts so renaming across the entire application takes a single edit.",
    },
    {
      question: "How is client and server data fetching structured?",
      answer:
        "Initial benchmark metrics stream on the server via native fetch inside React Suspense boundaries, while interactive capability filtering and pagination run through TanStack Query backed by typed Next.js Route Handlers.",
    },
    {
      question: "Why do filters and pagination update the URL?",
      answer:
        "Syncing category tabs, search terms, sort order, and page state with URL search params lets teammates bookmark or share exact capability views and keeps browser navigation predictable.",
    },
    {
      question: "When will early access invites roll out?",
      answer:
        "We are onboarding design partners in weekly cohorts. Submit the React Hook Form + Zod validated waitlist form below to receive priority onboarding notes and staging access.",
    },
  ],
  loader: {
    loadingDurationMs: 1650,
    impactDurationMs: 850,
    dockDurationMs: 580,
  },
} as const;
