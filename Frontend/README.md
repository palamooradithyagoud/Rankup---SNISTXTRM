# Practice — Landing Page & Frontend Stack

A modular Next.js App Router landing page built with a **White primary, Magenta secondary, and Purple accent** palette, featuring a full-screen rotating **Archery Target Loader** where an arrow strikes the 10-score black bullseye before gliding smoothly into the top-left hero brand slot.

## Tech Stack

| Layer               | Technology                                                                     |
| ------------------- | ------------------------------------------------------------------------------ |
| Framework & Routing | Next.js 16 (App Router + Partial Prerendering) + React 19                      |
| Language            | TypeScript (strict mode)                                                       |
| Styling & UI        | Tailwind CSS v4 + shadcn/ui (Radix Nova)                                       |
| Smooth Scrolling    | Lenis (`SmoothScrollProvider` — slow damped inertial scrolling)                |
| Icons               | Lucide React                                                                   |
| Data Fetching       | Native `fetch` on the server (Suspense-streamed), TanStack Query on the client |
| State Management    | React state for UI, URL search params for filters & pagination                 |
| Forms & Validation  | React Hook Form + Zod (client & API route validation)                          |
| E2E Testing         | Playwright                                                                     |
| Code Quality        | ESLint + Prettier + `prettier-plugin-tailwindcss`                              |

## Folder Structure

```text
public/
├── images/
│   └── hero-bg.png                  # Hero dark violet-to-black background
└── logos/                           # Official competitive exam & institute logos
    ├── apemcet.png
    ├── bits.svg
    ├── jee-adv.png
    ├── jee-main.png
    ├── neet.jpg
    ├── tseamcet.png
    └── vit.svg
src/
├── app/
│   ├── api/
│   │   ├── capabilities/route.ts    # Filterable & paginated modules API
│   │   ├── metrics/route.ts         # Live platform telemetry endpoint
│   │   └── waitlist/route.ts        # Zod-validated waitlist endpoint
│   ├── favicon.ico
│   ├── globals.css                  # Theme tokens & loader keyframes
│   ├── layout.tsx                   # Self-hosted Geist & Instrument Serif fonts
│   └── page.tsx                     # Root landing page
├── components/
│   ├── layout/
│   │   ├── header/
│   │   │   ├── brand-mark.tsx       # Docked archery target brand emblem
│   │   │   ├── explore-panel.tsx    # Quick Explore search, filters & preview cards
│   │   │   ├── notch-navbar.tsx     # Top white MacBook-notch header & Join Waitlist pill
│   │   │   ├── scrolled-navbar.tsx  # Scrolled white capsule navbar inside hero
│   │   │   └── site-header.tsx      # Hero-scoped scroll/hover/drawer coordinator
│   │   ├── landing-shell.tsx        # Intro loader + header + main + footer shell
│   │   └── site-footer.tsx          # Footer links & intro replay action
│   ├── loader/
│   │   ├── archery-loader.tsx       # Full-screen -> shrink -> arrow strike -> FLIP dock sequence
│   │   └── archery-target-svg.tsx   # Reusable archery board & arrow SVG
│   ├── providers/
│   │   ├── query-provider.tsx       # TanStack Query client provider
│   │   └── smooth-scroll-provider.tsx # Lenis slow inertial scroll + anchor easing
│   ├── sections/
│   │   ├── index.ts                 # Barrel export for landing sections
│   │   ├── hero-section.tsx         # Top framed hero with headline
│   │   ├── exam-showcase-section.tsx # Scroll-driven dark exam logo card marquee
│   │   ├── archery-practice-section.tsx # Scroll-driven archer arrow hit & practice CTA
│   │   ├── feature-stack-section.tsx # Sticky 4-card deck (Practice, Trick Bits, AI & Friends, Gamification)
│   │   └── mood-mascots.tsx         # Custom vector mascot sticker cards (Angie, Exie, Sadie, Hepi)
│   └── ui/                          # shadcn/ui Radix primitives
├── config/
│   └── site.ts                      # Centralized brand, nav, copy & loader timings
├── data/
│   ├── catalog.ts                   # Explore quick-panel catalog & waitlist store
│   └── exams.ts                     # Competitive exams metadata & official logo paths
├── lib/
│   ├── validations/
│   │   └── waitlist.ts              # Shared Zod schema for waitlist validation
│   └── utils.ts                     # Tailwind class merge helper
└── types/
    └── landing.ts                   # Shared TypeScript interfaces
tests/
└── e2e/
    └── landing.spec.ts              # Playwright end-to-end tests
```

## Updating the Brand Name

All brand labels, metadata, and landing copy are centralized in `src/config/site.ts` (`SITE_CONFIG.brand`). Update that file once to rebrand the header, hero, loader, metadata, and footer.

## Scripts

```bash
pnpm dev          # Start Next.js development server
pnpm build        # Build production bundle
pnpm start        # Start production server
pnpm lint         # Run ESLint
pnpm typecheck    # Generate Next.js route types and run tsc --noEmit
pnpm format       # Format all files with Prettier
pnpm format:check # Verify formatting
pnpm test:e2e     # Run Playwright end-to-end tests against production build
```
