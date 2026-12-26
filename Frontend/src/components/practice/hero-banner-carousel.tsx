"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";

interface HeroBannerSlide {
  id: string;
  src: string;
  alt: string;
  href: string;
}

const HERO_BANNER_SLIDES: HeroBannerSlide[] = [
  {
    id: "01-Beat-the-Clock",
    src: "/images/banners/ready/01-Beat-the-Clock.webp",
    alt: "Beat the Clock: 10 JEE Main PYQs in 10 min for +20 coins",
    href: "/practice/exam",
  },
  {
    id: "02-Battle-Arena",
    src: "/images/banners/ready/02-Battle-Arena.webp",
    alt: "Battle Arena: Play against a friend for +30 coins",
    href: "/practice/rankiee",
  },
  {
    id: "03-Sunday-Showdown",
    src: "/images/banners/ready/03-Sunday-Showdown.webp",
    alt: "Sunday Showdown: Compete for an all-India rank",
    href: "/practice/exam",
  },
  {
    id: "04-Physics-Blitz",
    src: "/images/banners/ready/04-Physics-Blitz.webp",
    alt: "Physics Blitz: Solve 5 physics numericals for +15 coins",
    href: "/practice/exam",
  },
  {
    id: "05-Perfect-10",
    src: "/images/banners/ready/05-Perfect-10.webp",
    alt: "Perfect 10: Get 10 answers right in a row for +50 coins",
    href: "/practice/exam",
  },
  {
    id: "06-Comeback-Round",
    src: "/images/banners/ready/06-Comeback-Round.webp",
    alt: "Comeback Round: Retry questions you missed for +25 coins",
    href: "/practice/exam",
  },
  {
    id: "07-Double-Coins",
    src: "/images/banners/ready/07-Double-Coins.webp",
    alt: "Double Coins: Earn 2x coins as you practice",
    href: "/practice/coins",
  },
  {
    id: "08-Boss-Battle",
    src: "/images/banners/ready/08-Boss-Battle.webp",
    alt: "Boss Battle: Solve PYQs to defeat Angie",
    href: "/practice/exam",
  },
];

const SWIPE_THRESHOLD_PX = 40;

export function HeroBannerCarousel() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const dragStartRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const lockedAxisRef = useRef<"x" | "y" | null>(null);
  const didSwipeRef = useRef(false);
  const wheelCooldownUntilRef = useRef(0);

  const goBy = useCallback((delta: number) => {
    setActiveIndex(
      (prev) => (prev + delta + HERO_BANNER_SLIDES.length) % HERO_BANNER_SLIDES.length
    );
  }, []);

  useEffect(() => {
    if (paused || isDragging) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % HERO_BANNER_SLIDES.length);
    }, 4200);
    return () => window.clearInterval(timer);
  }, [paused, isDragging]);

  const resetPointerState = useCallback(() => {
    dragStartRef.current = null;
    lockedAxisRef.current = null;
    setIsDragging(false);
    setDragOffset(0);
  }, []);

  useEffect(() => {
    if (!isDragging) return;

    const handleWindowMove = (e: PointerEvent) => {
      const start = dragStartRef.current;
      if (!start || start.pointerId !== e.pointerId) return;

      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;

      if (!lockedAxisRef.current && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) {
        lockedAxisRef.current = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
      }

      if (lockedAxisRef.current === "x") {
        if (Math.abs(dx) > 8) {
          didSwipeRef.current = true;
        }
        setDragOffset(dx);
      }
    };

    const handleWindowUp = (e: PointerEvent) => {
      const start = dragStartRef.current;
      if (!start || start.pointerId !== e.pointerId) return;

      const dx = e.clientX - start.x;
      if (lockedAxisRef.current === "x" || Math.abs(dx) >= SWIPE_THRESHOLD_PX) {
        if (dx <= -SWIPE_THRESHOLD_PX) {
          didSwipeRef.current = true;
          goBy(1);
        } else if (dx >= SWIPE_THRESHOLD_PX) {
          didSwipeRef.current = true;
          goBy(-1);
        }
      }
      resetPointerState();
    };

    window.addEventListener("pointermove", handleWindowMove);
    window.addEventListener("pointerup", handleWindowUp);
    window.addEventListener("pointercancel", resetPointerState);
    return () => {
      window.removeEventListener("pointermove", handleWindowMove);
      window.removeEventListener("pointerup", handleWindowUp);
      window.removeEventListener("pointercancel", resetPointerState);
    };
  }, [isDragging, goBy, resetPointerState]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    dragStartRef.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
    lockedAxisRef.current = null;
    didSwipeRef.current = false;
    setIsDragging(true);
    setDragOffset(0);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || Math.abs(e.deltaX) < 20) return;
    const now = Date.now();
    if (now < wheelCooldownUntilRef.current) return;
    wheelCooldownUntilRef.current = now + 450;
    goBy(e.deltaX > 0 ? 1 : -1);
  };

  return (
    <section
      aria-label="Featured practice banners"
      aria-roledescription="carousel"
      data-testid="practice-hero-carousel"
      data-active-index={activeIndex}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={() => setPaused(true)}
      onTouchEnd={() => setPaused(false)}
      className="px-4 pt-4"
    >
      <div
        role="region"
        aria-label="Swipe left or right to browse featured banners"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") goBy(1);
          if (e.key === "ArrowLeft") goBy(-1);
        }}
        onPointerDown={handlePointerDown}
        onWheel={handleWheel}
        onClickCapture={(e) => {
          if (didSwipeRef.current) {
            e.preventDefault();
            e.stopPropagation();
            didSwipeRef.current = false;
          }
        }}
        style={{ touchAction: "pan-y" }}
        className="cursor-grab overflow-hidden rounded-[20px] select-none active:cursor-grabbing"
      >
        <div
          className={
            isDragging && Math.abs(dragOffset) > 0
              ? "flex transition-none"
              : "flex transition-transform duration-400 ease-[cubic-bezier(0.22,1,0.36,1)]"
          }
          style={{
            transform: `translate3d(calc(-${activeIndex * 100}% + ${dragOffset}px), 0, 0)`,
          }}
        >
          {HERO_BANNER_SLIDES.map((slide, idx) => (
            <Link
              key={slide.id}
              href={slide.href}
              draggable={false}
              data-testid={`hero-banner-slide-${idx}`}
              className="block w-full shrink-0"
            >
              <Image
                src={slide.src}
                alt={slide.alt}
                width={1344}
                height={531}
                unoptimized
                priority={idx === 0}
                draggable={false}
                className="pointer-events-none block h-auto w-full select-none"
              />
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
