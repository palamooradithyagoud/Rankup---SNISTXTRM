"use client";

import Link from "next/link";
import { ArrowUpRight, ChevronDown, Menu, X } from "lucide-react";
import { BrandMark } from "@/components/layout/header/brand-mark";
import { Button } from "@/components/ui/button";
import { SITE_CONFIG } from "@/config/site";
import { cn } from "@/lib/utils";

interface ScrolledNavbarProps {
  isScrolled: boolean;
  mobileMenuOpen: boolean;
  onToggleMobileMenu: () => void;
}

export function ScrolledNavbar({
  isScrolled,
  mobileMenuOpen,
  onToggleMobileMenu,
}: ScrolledNavbarProps) {
  const leftLinks = SITE_CONFIG.navLinks.slice(0, 3);
  const rightLinks = SITE_CONFIG.navLinks.slice(3);

  const renderNavLink = (link: (typeof SITE_CONFIG.navLinks)[number]) => (
    <a
      key={link.label}
      href={link.href}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-[13.5px] font-medium whitespace-nowrap text-zinc-900 shadow-[0_6px_18px_rgba(15,8,26,0.11),0_1px_4px_rgba(15,8,26,0.07)] ring-1 ring-black/[0.06] transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgba(15,8,26,0.17),0_2px_6px_rgba(15,8,26,0.09)] xl:px-4 xl:text-[14px]"
    >
      <span>{link.label}</span>
      <ChevronDown className="size-3.5 text-zinc-600" />
    </a>
  );

  return (
    <div
      data-testid="scrolled-navbar"
      aria-hidden={!isScrolled}
      className={cn(
        "fixed top-4 left-1/2 z-40 w-[min(1120px,calc(100vw-2.5rem))] -translate-x-1/2 transition-[transform,opacity,visibility] duration-650 ease-[cubic-bezier(0.16,1,0.3,1)] sm:top-5",
        isScrolled
          ? "pointer-events-auto visible translate-y-0 opacity-100"
          : "pointer-events-none invisible -translate-y-6 opacity-0"
      )}
    >
      {/* Floating Detached Sculpted White Bar + Center Dipped Logo Cradle */}
      <div
        className={cn(
          "relative drop-shadow-[0_5px_12px_rgba(15,8,26,0.16)] drop-shadow-[0_18px_38px_rgba(15,8,26,0.34)] transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)]",
          isScrolled ? "scale-100" : "scale-95"
        )}
      >
        {/* Main Floating White Capsule Bar */}
        <div className="relative flex h-[62px] items-center rounded-[20px] bg-white px-5 text-zinc-900 sm:px-7">
          {/* Desktop 3-Zone Bar: Left Pill Chips | Center Brand Cradle | Right Pill Chips + Login */}
          <nav
            aria-label="Scrolled navigation"
            className="hidden w-full grid-cols-[1fr_auto_1fr] items-center gap-4 lg:grid"
          >
            <div className="flex items-center justify-start gap-2.5 xl:gap-3.5">
              {leftLinks.map(renderNavLink)}
            </div>

            {/* Center Spacer Matching the Dipped Cradle Width */}
            <div className="w-[210px] shrink-0 xl:w-[238px]" aria-hidden="true" />

            <div className="flex items-center justify-end gap-2.5 xl:gap-3.5">
              {rightLinks.map(renderNavLink)}

              <Link
                href="/login"
                className="group relative ml-1 inline-flex items-center gap-2 overflow-hidden rounded-full bg-zinc-950 py-1.5 pr-1.5 pl-4 text-[13.5px] font-semibold text-white shadow-none transition-colors duration-300 hover:bg-[#e60099] focus-visible:outline-2 focus-visible:outline-[#e60099]"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 right-1.5 size-7 -translate-y-1/2 rounded-full bg-[#e60099] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[13]"
                />
                <span className="relative z-10 whitespace-nowrap">Login</span>
                <span
                  aria-hidden="true"
                  className="relative z-10 flex size-7 items-center justify-center rounded-full text-white"
                >
                  <ArrowUpRight className="size-4 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:rotate-45" />
                </span>
              </Link>
            </div>
          </nav>

          {/* Mobile & Tablet Row */}
          <div className="flex w-full items-center justify-start lg:hidden">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-9 text-zinc-900 hover:bg-zinc-100 hover:text-black"
              onClick={onToggleMobileMenu}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
            >
              {mobileMenuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
            </Button>
          </div>
        </div>

        {/* Sculpted Downward Center Dip SVG Curve */}
        <svg
          width="304"
          height="22"
          viewBox="0 0 304 22"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute top-[61px] left-1/2 block h-[18px] w-[214px] -translate-x-1/2 sm:h-[20px] sm:w-[258px] lg:h-[22px] lg:w-[304px]"
        >
          <path d="M 0,0 L 304,0 C 284,0 280,22 258,22 L 46,22 C 24,22 20,0 0,0 Z" fill="#ffffff" />
        </svg>

        {/* Centered Brand Lockup Seated Inside the Dipped Cradle */}
        <a
          href="#top"
          aria-label={`${SITE_CONFIG.brand.name} home`}
          className="absolute top-[11px] left-1/2 z-20 flex -translate-x-1/2 items-center gap-2.5 rounded-xl px-2 py-1 text-zinc-950 transition-transform duration-200 hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-black"
        >
          <BrandMark size="lg" idPrefix="brand-mark-scrolled" />
          <span className="text-[18px] font-bold tracking-tight whitespace-nowrap text-zinc-950 lg:text-[21px]">
            {SITE_CONFIG.brand.name}
          </span>
        </a>
      </div>
    </div>
  );
}
