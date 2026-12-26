"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CoinIconSvg } from "@/components/practice/coin-icon-svg";
import { SyncedReactionImage } from "@/components/practice/synced-reaction-image";
import { ensureDailyGoalInitialized, getLocalDateKey } from "@/lib/daily-goal";
import {
  COINS_PER_CORRECT_ANSWER,
  getQuestionProgressSnapshot,
  getResolvedQuestionProgress,
  getServerQuestionProgressSnapshot,
  subscribeQuestionProgress,
} from "@/lib/question-progress";
import { preloadHepiCoinsAudio, stopHepiCoinsAudio } from "@/lib/student-profile";

const TOTAL_LEVELS = 30;
const COINS_PER_LEVEL = COINS_PER_CORRECT_ANSWER;

type LevelNodeKind = "start-chest" | "milestone-chest" | "bonus-machine" | "grand-gift" | "tile";
type LevelNodeState = "completed" | "active" | "locked";

interface LevelNodePoint {
  step: number;
  x: number;
  y: number;
  kind: LevelNodeKind;
}

const STEP_X = 40;
const STEP_Y = 26.5;

function buildZigzagLevelPoints(): LevelNodePoint[] {
  const points: LevelNodePoint[] = [];
  const leftX = 50;
  const rightX = leftX + 7 * STEP_X;
  const startY = 82;

  for (let step = 0; step <= TOTAL_LEVELS; step += 1) {
    let x = leftX;
    if (step <= 7) {
      x = leftX + step * STEP_X;
    } else if (step <= 14) {
      x = rightX - (step - 7) * STEP_X;
    } else if (step <= 21) {
      x = leftX + (step - 14) * STEP_X;
    } else if (step <= 28) {
      x = rightX - (step - 21) * STEP_X;
    } else {
      x = leftX + (step - 28) * STEP_X;
    }
    const y = startY + step * STEP_Y;

    let kind: LevelNodeKind = "tile";
    if (step === 0) kind = "start-chest";
    else if (step === 7 || step === 14 || step === 21 || step === 28) kind = "milestone-chest";
    else if (step === 23) kind = "bonus-machine";
    else if (step === TOTAL_LEVELS) kind = "grand-gift";

    points.push({ step, x, y, kind });
  }
  return points;
}

const ZIGZAG_POINTS = buildZigzagLevelPoints();

function OpenStartChestSvg({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      {/* Pedestal column & gold cap */}
      <path d="M-25,4 L0,17 L0,49 L-25,36 Z" fill="#2b2e38" />
      <path d="M0,17 L25,4 L25,36 L0,49 Z" fill="#22252e" />
      <polygon points="0,-10 27,4 0,17 -27,4" fill="#eab308" />
      <path d="M-27,4 L0,17 L0,22 L-27,9 Z" fill="#ca8a04" />
      <path d="M0,17 L27,4 L27,9 L0,22 Z" fill="#a16207" />

      {/* Open golden chest */}
      <path d="M-17,-15 L0,-5 L0,11 L-17,1 Z" fill="#facc15" />
      <path d="M0,-5 L17,-15 L17,1 L0,11 Z" fill="#eab308" />
      <polygon points="0,-24 17,-15 0,-5 -17,-15" fill="#fef08a" />
      {/* Raised lid */}
      <polygon points="-2,-36 16,-27 0,-18 -18,-27" fill="#fde047" />
      <path d="M-18,-27 L0,-18 L-2,-12 L-18,-21 Z" fill="#eab308" />
    </g>
  );
}

function MilestoneQuestionChestSvg({
  x,
  y,
  unlocked,
}: {
  x: number;
  y: number;
  unlocked: boolean;
}) {
  const cubeLeft = unlocked ? "#e60099" : "#eab308";
  const cubeRight = unlocked ? "#be007d" : "#ca8a04";
  const cubeTop = unlocked ? "#ff47bf" : "#fde047";
  const textFill = unlocked ? "#ffffff" : "#854d0e";

  return (
    <g transform={`translate(${x}, ${y})`}>
      {/* Pedestal column & gold cap */}
      <path d="M-24,4 L0,16 L0,47 L-24,35 Z" fill="#2b2e38" />
      <path d="M0,16 L24,4 L24,35 L0,47 Z" fill="#22252e" />
      <polygon points="0,-9 26,4 0,16 -26,4" fill="#eab308" />
      <path d="M-26,4 L0,16 L0,21 L-26,9 Z" fill="#ca8a04" />
      <path d="M0,16 L26,4 L26,9 L0,21 Z" fill="#a16207" />

      {/* 3D Isometric Mystery Cube */}
      <polygon points="0,-31 18,-21 0,-12 -18,-21" fill={cubeTop} />
      <path d="M-18,-21 L0,-12 L0,7 L-18,-2 Z" fill={cubeLeft} />
      <path d="M0,-12 L18,-21 L18,-2 L0,7 Z" fill={cubeRight} />
      <text
        x="-9"
        y="-2.5"
        textAnchor="middle"
        fontSize="13.5"
        fontWeight="800"
        fill={textFill}
        transform="skewY(25)"
      >
        ?
      </text>
      <text
        x="9"
        y="-2.5"
        textAnchor="middle"
        fontSize="13.5"
        fontWeight="800"
        fill={textFill}
        transform="skewY(-25)"
      >
        ?
      </text>
    </g>
  );
}

function BonusMiniMachineSvg({ x, y, unlocked }: { x: number; y: number; unlocked: boolean }) {
  const bodyColor = unlocked ? "#e60099" : "#d91b86";
  const sideColor = unlocked ? "#9d0066" : "#8f1159";

  return (
    <g transform={`translate(${x - 6}, ${y - 34})`}>
      <polygon points="-13,-4 4,-12 17,-5 0,3" fill="#ff4dbb" />
      <path d="M-13,-4 L0,3 L0,16 L-13,9 Z" fill={bodyColor} />
      <path d="M0,3 L17,-5 L17,8 L0,16 Z" fill={sideColor} />
      <rect x="-9" y="1" width="9" height="6.5" rx="1.5" fill="#e0f2fe" transform="skewY(25)" />
      <line
        x1="17"
        y1="0"
        x2="21"
        y2="-9"
        stroke="#e4e4e7"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <circle cx="21.5" cy="-10" r="2.6" fill="#ef4444" />
    </g>
  );
}

function GrandGiftBoxSvg({ x, y, unlocked }: { x: number; y: number; unlocked: boolean }) {
  const boxFront = unlocked ? "#f43f5e" : "#e60099";
  const boxSide = unlocked ? "#be123c" : "#a80070";
  const boxTop = unlocked ? "#fda4af" : "#ff4dc4";

  return (
    <g transform={`translate(${x}, ${y - 16})`}>
      <rect
        x="-26"
        y="-44"
        width="52"
        height="17"
        rx="6"
        fill="#27272b"
        stroke="#3f3f46"
        strokeWidth="1"
      />
      <text x="0" y="-32.5" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#ffffff">
        Level 30
      </text>

      <polygon points="0,-24 20,-15 0,-5 -20,-15" fill={boxTop} />
      <path d="M-20,-15 L0,-5 L0,13 L-20,3 Z" fill={boxFront} />
      <path d="M0,-5 L20,-15 L20,3 L0,13 Z" fill={boxSide} />

      <path d="M-11,-11 L-7,-9 L-7,9 L-11,7 Z" fill="#fef08a" opacity="0.92" />
      <path d="M7,-9 L11,-11 L11,7 L7,9 Z" fill="#fde047" opacity="0.92" />
      <ellipse cx="-4.5" cy="-21" rx="4.5" ry="2.6" fill="#fde047" />
      <ellipse cx="4.5" cy="-21" rx="4.5" ry="2.6" fill="#facc15" />
    </g>
  );
}

function IsometricLevelTile({
  point,
  state,
  isSelected,
  onSelect,
}: {
  point: LevelNodePoint;
  state: LevelNodeState;
  isSelected: boolean;
  onSelect: (step: number) => void;
}) {
  if (point.kind === "start-chest") {
    return (
      <g
        data-testid="coins-level-0"
        data-state="completed"
        onClick={() => onSelect(0)}
        className="cursor-pointer"
      >
        <OpenStartChestSvg x={point.x} y={point.y} />
      </g>
    );
  }

  if (point.kind === "milestone-chest") {
    const unlocked = state === "completed" || state === "active";
    return (
      <g
        data-testid={`coins-level-${point.step}`}
        data-state={state}
        onClick={() => onSelect(point.step)}
        className="cursor-pointer"
      >
        <MilestoneQuestionChestSvg x={point.x} y={point.y} unlocked={unlocked} />
      </g>
    );
  }

  let topFill = "#2c303a";
  let bottomFill = "#1c1f26";
  let strokeColor = isSelected ? "#ffffff" : "#424857";
  let textFill = "#d4d4d8";

  if (state === "completed") {
    topFill = "#e60099";
    bottomFill = "#990066";
    strokeColor = isSelected ? "#ffffff" : "#ff4dc4";
    textFill = "#ffffff";
  } else if (state === "active") {
    topFill = "#facc15";
    bottomFill = "#b45309";
    strokeColor = isSelected ? "#ffffff" : "#fef08a";
    textFill = "#422006";
  }

  return (
    <g
      data-testid={`coins-level-${point.step}`}
      data-state={state}
      onClick={() => onSelect(point.step)}
      className="cursor-pointer"
    >
      {/* Large, chunky 3D isometric bottom extrusion */}
      <g transform={`translate(${point.x}, ${point.y + 8}) scale(1, 0.62) rotate(45)`}>
        <rect x="-23.5" y="-23.5" width="47" height="47" rx="9" fill={bottomFill} />
      </g>

      {/* Large, chunky 3D isometric top bevel surface */}
      <g transform={`translate(${point.x}, ${point.y}) scale(1, 0.62) rotate(45)`}>
        <rect
          x="-23.5"
          y="-23.5"
          width="47"
          height="47"
          rx="9"
          fill={topFill}
          stroke={strokeColor}
          strokeWidth={isSelected ? "2.2" : "1.3"}
        />
        <text
          x="0"
          y="6.5"
          textAnchor="middle"
          fontSize="17.5"
          fontWeight="800"
          fill={textFill}
          transform="rotate(-45)"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {point.step}
        </text>
      </g>

      {point.kind === "bonus-machine" && (
        <BonusMiniMachineSvg x={point.x} y={point.y} unlocked={state === "completed"} />
      )}
      {point.kind === "grand-gift" && (
        <GrandGiftBoxSvg x={point.x} y={point.y} unlocked={state === "completed"} />
      )}
    </g>
  );
}

export function CoinsView() {
  const rawProgress = useSyncExternalStore(
    subscribeQuestionProgress,
    getQuestionProgressSnapshot,
    getServerQuestionProgressSnapshot
  );
  const progress = getResolvedQuestionProgress(rawProgress);

  useEffect(() => {
    ensureDailyGoalInitialized(getLocalDateKey());
    preloadHepiCoinsAudio();
    return () => {
      stopHepiCoinsAudio();
    };
  }, []);

  const coins = Math.max(0, progress.coins);
  const completedLevels = Math.min(TOTAL_LEVELS, Math.floor(coins / COINS_PER_LEVEL));
  const activeTargetLevel = Math.min(TOTAL_LEVELS, completedLevels + 1);
  const coinsIntoCurrentLevel = coins % COINS_PER_LEVEL;
  const coinsNeededForNext =
    completedLevels >= TOTAL_LEVELS ? 0 : COINS_PER_LEVEL - coinsIntoCurrentLevel;

  const [selectedStep, setSelectedStep] = useState<number | null>(null);
  const highlightedStep = selectedStep ?? activeTargetLevel;

  const highlightedSummary = useMemo(() => {
    if (highlightedStep === 0) {
      return "Start Chest Unlocked · Solve your first question (+5 Coins) for Level 1.";
    }
    const requiredCoins = highlightedStep * COINS_PER_LEVEL;
    const isCompleted = highlightedStep <= completedLevels;
    const isCurrent = highlightedStep === activeTargetLevel && completedLevels < TOTAL_LEVELS;
    if (isCompleted) {
      return `Level ${highlightedStep} Unlocked · Reached at ${requiredCoins} Coins`;
    }
    if (isCurrent) {
      const remaining = Math.max(0, requiredCoins - coins);
      return `Current Goal: Level ${highlightedStep} · Need ${remaining} more ${remaining === 1 ? "Coin" : "Coins"}`;
    }
    const rewardLabel =
      highlightedStep === 7 ||
      highlightedStep === 14 ||
      highlightedStep === 21 ||
      highlightedStep === 28
        ? "Milestone Box"
        : highlightedStep === 23
          ? "Bonus Spin Milestone"
          : highlightedStep === TOTAL_LEVELS
            ? "Grand Gift Milestone"
            : `Level ${highlightedStep}`;
    return `${rewardLabel} · Unlocks at ${requiredCoins} Coins`;
  }, [highlightedStep, completedLevels, activeTargetLevel, coins]);

  return (
    <main
      data-testid="coins-page"
      className="flex min-h-screen w-full justify-center bg-[#18181b] text-white"
    >
      <div className="flex min-h-screen w-full max-w-[460px] flex-col bg-[#1d1d1d] px-4 pt-4 pb-12">
        {/* Top Bar */}
        <header className="flex items-center justify-between">
          <Link
            href="/practice"
            aria-label="Back to practice"
            className="flex size-9 items-center justify-center rounded-full border border-white/15 text-white transition-colors hover:bg-white/[0.06]"
          >
            <ArrowLeft className="size-4.5" />
          </Link>

          <h1 className="text-[15px] font-bold tracking-tight text-white">Coins &amp; Levels</h1>

          <span className="text-xs font-semibold text-zinc-300 tabular-nums">
            Lv {completedLevels}/{TOTAL_LEVELS}
          </span>
        </header>

        {/* Hero Animation + Downside Coins Readout (No Background Card) */}
        <section
          aria-label="Hepi coins balance"
          data-testid="coins-hero-section"
          className="mt-1 flex flex-col items-center text-center"
        >
          <SyncedReactionImage
            kind="hepiCoins"
            src="/animations/hepi-coins.webp"
            alt="Hepi coins mascot"
            width={512}
            height={512}
            restartAudio={false}
            className="-mb-3 aspect-square h-auto w-[210px] object-contain select-none"
          />

          <div data-testid="coins-balance-card" className="flex flex-col items-center">
            <div className="flex items-center gap-2">
              <CoinIconSvg idPrefix="coins-page-hero" className="size-7 shrink-0" />
              <span className="text-4xl leading-none font-extrabold tracking-tight text-amber-300 tabular-nums">
                {coins}
              </span>
              <span className="text-base font-bold text-amber-200/90">Coins</span>
            </div>
            <p className="mt-1.5 text-xs font-medium text-zinc-300">
              {coinsNeededForNext > 0
                ? `${coinsNeededForNext} more coins to unlock Level ${activeTargetLevel}`
                : "Maximum Level 30 achieved!"}
            </p>
          </div>
        </section>

        {/* Downside: Full-Width Card-Free Zigzag Isometric Levels Path */}
        <section
          aria-label="Coins level progression path"
          data-testid="coins-levels-section"
          className="mt-6 w-full"
        >
          <div className="mb-1 flex items-center justify-between px-1">
            <h2 className="text-xs font-bold tracking-wide text-zinc-200 uppercase">
              Level Journey
            </h2>
            <span className="text-[11px] font-medium text-zinc-400">+5 Coins per solved Q</span>
          </div>

          <p
            data-testid="coins-level-status"
            className="mb-2 text-center text-xs font-medium text-zinc-300"
          >
            {highlightedSummary}
          </p>

          <svg
            data-testid="coins-levels-path"
            viewBox="0 0 380 940"
            className="h-auto w-full select-none"
            role="img"
            aria-label="Isometric zigzag level progression from start to Level 30"
          >
            {ZIGZAG_POINTS.map((point) => {
              let state: LevelNodeState = "locked";
              if (point.step === 0 || point.step <= completedLevels) {
                state = "completed";
              } else if (point.step === activeTargetLevel) {
                state = "active";
              }

              return (
                <IsometricLevelTile
                  key={point.step}
                  point={point}
                  state={state}
                  isSelected={selectedStep === point.step}
                  onSelect={(step) => setSelectedStep(step)}
                />
              );
            })}
          </svg>
        </section>
      </div>
    </main>
  );
}
