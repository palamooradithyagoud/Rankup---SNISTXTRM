"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  isImageAssetReady,
  playReactionSound,
  preloadImageAsset,
  type ReactionMediaKind,
} from "@/lib/reaction-media";
import { cn } from "@/lib/utils";

interface SyncedReactionImageProps {
  kind: ReactionMediaKind;
  src: string;
  alt: string;
  width: number;
  height: number;
  className?: string;
  playAudio?: boolean;
  restartAudio?: boolean;
  maxWaitMs?: number;
  onSyncedStart?: () => void;
}

export function SyncedReactionImage({
  kind,
  src,
  alt,
  width,
  height,
  className,
  playAudio = true,
  restartAudio = true,
  maxWaitMs = 450,
  onSyncedStart,
}: SyncedReactionImageProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const startedRef = useRef(false);
  const onSyncedStartRef = useRef(onSyncedStart);
  const [ready, setReady] = useState(() => isImageAssetReady(src));

  useEffect(() => {
    onSyncedStartRef.current = onSyncedStart;
  }, [onSyncedStart]);

  useEffect(() => {
    let cancelled = false;
    let rafId: number | null = null;
    startedRef.current = false;

    const triggerSyncedStart = () => {
      if (cancelled || startedRef.current) return;
      startedRef.current = true;
      rafId = window.requestAnimationFrame(() => {
        if (cancelled) return;
        setReady(true);
        if (playAudio) {
          playReactionSound(kind, restartAudio);
        }
        onSyncedStartRef.current?.();
      });
    };

    const waitAndStart = async () => {
      const img = imgRef.current;
      if (isImageAssetReady(src)) {
        triggerSyncedStart();
        return;
      }

      if (img && img.complete && img.naturalWidth > 0) {
        if (typeof img.decode === "function") {
          try {
            await img.decode();
          } catch {
            // Ignore decode issues and proceed cleanly
          }
        }
        triggerSyncedStart();
        return;
      }

      await Promise.race([
        preloadImageAsset(src),
        new Promise<void>((resolve) => window.setTimeout(resolve, maxWaitMs)),
      ]);
      triggerSyncedStart();
    };

    void waitAndStart();

    return () => {
      cancelled = true;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [src, kind, playAudio, restartAudio, maxWaitMs]);

  return (
    <Image
      ref={imgRef}
      src={src}
      alt={alt}
      width={width}
      height={height}
      unoptimized
      priority
      className={cn(className, !ready && "will-change-transform")}
    />
  );
}
