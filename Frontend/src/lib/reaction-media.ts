"use client";

export type ReactionMediaKind =
  | "highFive"
  | "streak"
  | "correct"
  | "wrong"
  | "angieFire"
  | "sadieKiss"
  | "hepiLiftOff"
  | "hepiCoins";

interface ReactionAssetSpec {
  imageSrc: string;
  audioSrc: string;
}

export const REACTION_ASSETS: Record<ReactionMediaKind, ReactionAssetSpec> = {
  highFive: {
    imageSrc: "/animations/team-high-five.webp",
    audioSrc: "/audio/team-high-five.mp3",
  },
  streak: {
    imageSrc: "/animations/hepi-streak.webp",
    audioSrc: "/audio/hepi-streak.mp3",
  },
  correct: {
    imageSrc: "/animations/exie-correct-answer.webp",
    audioSrc: "/audio/exie-correct-answer.mp3",
  },
  wrong: {
    imageSrc: "/animations/sadie-wrong-answer.webp",
    audioSrc: "/audio/sadie-wrong-answer.mp3",
  },
  angieFire: {
    imageSrc: "/animations/angie-on-fire.webp",
    audioSrc: "/audio/angie-on-fire.mp3",
  },
  sadieKiss: {
    imageSrc: "/animations/sadie-blown-kiss.webp",
    audioSrc: "/audio/sadie-blown-kiss.mp3",
  },
  hepiLiftOff: {
    imageSrc: "/animations/hepi-lift-off.webp",
    audioSrc: "/audio/hepi-lift-off.mp3",
  },
  hepiCoins: {
    imageSrc: "/animations/hepi-coins.webp",
    audioSrc: "/audio/hepi-coins.mp3",
  },
};

const ALL_REACTION_KINDS: ReactionMediaKind[] = [
  "correct",
  "wrong",
  "streak",
  "angieFire",
  "sadieKiss",
  "hepiLiftOff",
];

let sharedAudioCtx: AudioContext | null = null;
let unlockerInstalled = false;
let celebrationGestureCleanup: (() => void) | null = null;

const decodedBufferMap = new Map<ReactionMediaKind, AudioBuffer>();
const audioDecodePromises = new Map<ReactionMediaKind, Promise<void>>();
const activeBufferSources = new Map<ReactionMediaKind, AudioBufferSourceNode>();
const cachedHtmlAudioMap = new Map<ReactionMediaKind, HTMLAudioElement>();

const retainedImages = new Map<string, HTMLImageElement>();
const readyImages = new Set<string>();
const imageDecodePromises = new Map<string, Promise<void>>();

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (sharedAudioCtx) return sharedAudioCtx;
  const Ctor =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    sharedAudioCtx = new Ctor();
  } catch {
    return null;
  }
  return sharedAudioCtx;
}

export function unlockReactionAudio(): void {
  if (typeof window === "undefined") return;
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    void ctx.resume().catch(() => {});
  }
  try {
    const buffer = ctx.createBuffer(1, 1, 22050);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    src.start(0);
  } catch {
    // Ignore unlock failures on headless/restricted browsers
  }
}

export function installReactionAudioUnlocker(): void {
  if (typeof window === "undefined" || unlockerInstalled) return;
  unlockerInstalled = true;
  const handleGesture = () => {
    unlockReactionAudio();
    for (const kind of Object.keys(REACTION_ASSETS) as ReactionMediaKind[]) {
      if (decodedBufferMap.has(kind)) continue;
      void preloadAudioKind(kind);
    }
  };
  for (const ev of ["pointerdown", "touchstart", "keydown"] as const) {
    window.addEventListener(ev, handleGesture, { capture: true, passive: true });
  }
}

function getOrCreateHtmlAudio(kind: ReactionMediaKind): HTMLAudioElement {
  const existing = cachedHtmlAudioMap.get(kind);
  if (existing) return existing;
  const audio = new Audio(REACTION_ASSETS[kind].audioSrc);
  audio.preload = "auto";
  audio.volume = 1.0;
  cachedHtmlAudioMap.set(kind, audio);
  return audio;
}

function preloadAudioKind(kind: ReactionMediaKind): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  const existing = audioDecodePromises.get(kind);
  if (existing) return existing;

  getOrCreateHtmlAudio(kind);

  const promise = (async () => {
    const ctx = getAudioContext();
    if (!ctx) return;
    const response = await fetch(REACTION_ASSETS[kind].audioSrc, { cache: "force-cache" });
    if (!response.ok) return;
    const arr = await response.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arr);
    decodedBufferMap.set(kind, decoded);
  })().catch(() => {
    // Keep HTMLAudio fallback ready
  });

  audioDecodePromises.set(kind, promise);
  return promise;
}

export function isImageAssetReady(src: string): boolean {
  return readyImages.has(src);
}

export function preloadImageAsset(src: string): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (readyImages.has(src)) return Promise.resolve();
  const existing = imageDecodePromises.get(src);
  if (existing) return existing;

  const promise = (async () => {
    const img = new window.Image();
    img.decoding = "sync";
    img.src = src;
    retainedImages.set(src, img);

    if (typeof img.decode === "function") {
      try {
        await img.decode();
        readyImages.add(src);
        return;
      } catch {
        // Fall through to onload/complete check below
      }
    }

    if (img.complete && img.naturalWidth > 0) {
      readyImages.add(src);
      return;
    }

    await new Promise<void>((resolve) => {
      const done = () => {
        readyImages.add(src);
        resolve();
      };
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", () => resolve(), { once: true });
    });
  })().catch(() => {});

  imageDecodePromises.set(src, promise);
  return promise;
}

export function preloadReactionKind(kind: ReactionMediaKind): void {
  if (typeof window === "undefined") return;
  installReactionAudioUnlocker();
  void preloadImageAsset(REACTION_ASSETS[kind].imageSrc);
  void preloadAudioKind(kind);
}

export function preloadAllQuestionReactions(): void {
  if (typeof window === "undefined") return;
  installReactionAudioUnlocker();
  for (const kind of ALL_REACTION_KINDS) {
    void preloadImageAsset(REACTION_ASSETS[kind].imageSrc);
    void preloadAudioKind(kind);
  }
}

export function stopReactionKind(kind: ReactionMediaKind): void {
  const activeSrc = activeBufferSources.get(kind);
  if (activeSrc) {
    try {
      activeSrc.stop();
      activeSrc.disconnect();
    } catch {
      // Node may already have finished
    }
    activeBufferSources.delete(kind);
  }

  const htmlAudio = cachedHtmlAudioMap.get(kind);
  if (htmlAudio && !htmlAudio.paused) {
    htmlAudio.pause();
    htmlAudio.currentTime = 0;
  }
}

function stopConflictingAudio(kind: ReactionMediaKind): void {
  if (kind === "correct") stopReactionKind("wrong");
  if (kind === "wrong") stopReactionKind("correct");
  if (kind === "angieFire") {
    stopReactionKind("sadieKiss");
    stopReactionKind("hepiLiftOff");
  }
  if (kind === "sadieKiss") {
    stopReactionKind("angieFire");
    stopReactionKind("hepiLiftOff");
  }
  if (kind === "hepiLiftOff") {
    stopReactionKind("angieFire");
    stopReactionKind("sadieKiss");
  }
}

export function stopReactionAudio(kind: ReactionMediaKind): void {
  if (celebrationGestureCleanup) {
    celebrationGestureCleanup();
    celebrationGestureCleanup = null;
  }
  stopReactionKind(kind);
}

function scheduleGestureFallback(kind: ReactionMediaKind): void {
  if (typeof window === "undefined") return;
  const events = ["pointerdown", "touchstart", "keydown"] as const;
  const onFirstGesture = () => {
    if (celebrationGestureCleanup) {
      celebrationGestureCleanup();
      celebrationGestureCleanup = null;
    }
    unlockReactionAudio();
    playReactionSound(kind, true);
  };
  for (const ev of events) {
    window.addEventListener(ev, onFirstGesture, { capture: true, once: true });
  }
  celebrationGestureCleanup = () => {
    for (const ev of events) {
      window.removeEventListener(ev, onFirstGesture, { capture: true });
    }
  };
}

export function playReactionSound(kind: ReactionMediaKind, restartIfPlaying = false): void {
  if (typeof window === "undefined") return;
  installReactionAudioUnlocker();

  if (celebrationGestureCleanup) {
    celebrationGestureCleanup();
    celebrationGestureCleanup = null;
  }

  stopConflictingAudio(kind);

  const ctx = getAudioContext();
  const buffer = decodedBufferMap.get(kind);

  if (ctx && ctx.state === "running" && buffer) {
    if (activeBufferSources.has(kind) && !restartIfPlaying) {
      return;
    }
    stopReactionKind(kind);
    try {
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      gain.gain.value = 1.0;
      source.buffer = buffer;
      source.connect(gain);
      gain.connect(ctx.destination);
      source.onended = () => {
        if (activeBufferSources.get(kind) === source) {
          activeBufferSources.delete(kind);
        }
        try {
          source.disconnect();
          gain.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      };
      activeBufferSources.set(kind, source);
      source.start(0);
      return;
    } catch {
      // Fall back to HTMLAudio below
    }
  }

  if (ctx && ctx.state === "suspended") {
    void ctx.resume().catch(() => {});
  }

  try {
    const audio = getOrCreateHtmlAudio(kind);
    if (!audio.paused && !restartIfPlaying) {
      return;
    }
    audio.volume = 1.0;
    audio.currentTime = 0;
    const attempt = audio.play();
    if (attempt && typeof attempt.catch === "function") {
      attempt.catch(() => {
        scheduleGestureFallback(kind);
      });
    }
  } catch {
    // Ignore audio errors in headless/restricted browsers
  }
}
