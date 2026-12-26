"use client";

import Link from "next/link";
import { ArrowUpRight, ChevronDown, Menu, X } from "lucide-react";
import { BrandMark } from "@/components/layout/header/brand-mark";
import { Button } from "@/components/ui/button";
import { SITE_CONFIG } from "@/config/site";
import { cn } from "@/lib/utils";

interface NotchNavbarProps {
  isScrolled: boolean;
  pillVisible: boolean;
  logoReady: boolean;
  mobileMenuOpen: boolean;
  onToggleMobileMenu: () => void;
}

export function NotchNavbar({
  isScrolled,
  pillVisible,
  logoReady,
  mobileMenuOpen,
  onToggleMobileMenu,
}: NotchNavbarProps) {
  const leftLinks = SITE_CONFIG.navLinks.slice(0, 3);
  const rightLinks = SITE_CONFIG.navLinks.slice(3);

  const renderNavLink = (link: (typeof SITE_CONFIG.navLinks)[number]) => (
    <a
      key={link.label}
      href={link.href}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white px-3.5 py-2 text-[13.5px] font-medium whitespace-nowrap text-zinc-900 shadow-[0_6px_18px_rgba(15,8,26,0.11),0_1px_4px_rgba(15,8,26,0.07)] ring-1 ring-black/[0.06] transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgba(15,8,26,0.17),0_2px_6px_rgba(15,8,26,0.09)] xl:px-4.5 xl:text-[14px]"
    >
      <span>{link.label}</span>
      <ChevronDown className="size-3.5 text-zinc-600" />
    </a>
  );

  return (
    <div
      aria-hidden={isScrolled}
      className={cn(
        "fixed top-0 right-0 left-0 z-40 flex flex-col items-center transition-[transform,opacity,visibility] duration-650 ease-[cubic-bezier(0.22,1,0.36,1)]",
        isScrolled
          ? "pointer-events-none invisible -translate-y-6 opacity-0"
          : "pointer-events-auto visible translate-y-0 opacity-100"
      )}
    >
      {/* Top White Bezel Seamlessly Connecting Viewport Top Frame With Navbar */}
      <div className="relative z-20 h-[10px] w-full bg-white sm:h-[12px]" aria-hidden="true" />

      <div className="w-[min(1180px,calc(100vw-3rem))]">
        {/* Unified Sculpted White Navbar Connected Directly to Top Frame */}
        <div className="relative -mt-px drop-shadow-[0_4px_10px_rgba(15,8,26,0.14)] drop-shadow-[0_16px_34px_rgba(15,8,26,0.28)]">
          {/* Left Concave Top Shoulder Fillet */}
          <svg
            width="24"
            height="28"
            viewBox="0 0 24 28"
            aria-hidden="true"
            style={{ right: "calc(100% - 2px)" }}
            className="pointer-events-none absolute top-0 block"
          >
            <path d="M 0,0 L 24,0 L 24,28 L 22,28 C 22,12 13,0 0,0 Z" fill="#ffffff" />
          </svg>

          {/* Right Concave Top Shoulder Fillet */}
          <svg
            width="24"
            height="28"
            viewBox="0 0 24 28"
            aria-hidden="true"
            style={{ left: "calc(100% - 2px)" }}
            className="pointer-events-none absolute top-0 block"
          >
            <path d="M 0,0 L 24,0 C 11,0 2,12 2,28 L 0,28 Z" fill="#ffffff" />
          </svg>

          {/* Main Horizontal White Bar Flush With Top White Frame */}
          <div className="relative flex h-[68px] items-center rounded-b-[22px] bg-white px-5 text-zinc-900 sm:px-7">
            {/* Desktop 3-Zone Bar: Left Pill Chips | Center Brand Cradle | Right Pill Chips + Login */}
            <nav
              aria-label="Primary navigation"
              className="hidden w-full grid-cols-[1fr_auto_1fr] items-center gap-4 lg:grid"
            >
              <div className="flex items-center justify-start gap-2.5 xl:gap-4">
                {leftLinks.map(renderNavLink)}
              </div>

              {/* Center Spacer Matching the Larger Dipped Cradle Width */}
              <div className="w-[216px] shrink-0 xl:w-[250px]" aria-hidden="true" />

              <div className="flex items-center justify-end gap-2.5 xl:gap-4">
                {rightLinks.map(renderNavLink)}

                <div data-testid="header-cta-right" className="ml-1">
                  <Link
                    href="/login"
                    className="group relative inline-flex items-center gap-2.5 overflow-hidden rounded-full bg-zinc-950 py-1.5 pr-1.5 pl-4 text-[14px] font-semibold text-white shadow-none transition-colors duration-300 hover:bg-[#e60099] focus-visible:outline-2 focus-visible:outline-[#e60099]"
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
              </div>
            </nav>

            {/* Mobile & Tablet Row (Menu trigger left, Login pill kept out of bar to keep center Practice logo crisp) */}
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
            width="316"
            height="24"
            viewBox="0 0 316 24"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="pointer-events-none absolute top-[67px] left-1/2 block h-[18px] w-[216px] -translate-x-1/2 sm:h-[20px] sm:w-[264px] lg:h-[24px] lg:w-[316px]"
          >
            <path
              d="M 0,0 L 316,0 C 296,0 291,24 268,24 L 48,24 C 25,24 20,0 0,0 Z"
              fill="#ffffff"
            />
          </svg>

          {/* Centered Brand Lockup Seated Inside the Dipped Cradle (also serves as Loader FLIP dock target) */}
          <a
            href="#top"
            data-testid="brand-logo-left"
            className={cn(
              "absolute top-[13px] left-1/2 z-20 flex -translate-x-1/2 items-center gap-2.5 rounded-xl px-2 py-1 text-zinc-950 transition-opacity duration-300 focus-visible:outline-2 focus-visible:outline-black sm:gap-3",
              pillVisible ? "opacity-100" : "opacity-0"
            )}
          >
            <BrandMark isHeaderSlot visible={logoReady} size="lg" idPrefix="brand-mark-top" />
            <span
              className={cn(
                "text-[18px] font-bold tracking-tight whitespace-nowrap text-zinc-950 transition-opacity duration-200 lg:text-[21px] xl:text-[23px]",
                pillVisible ? "opacity-100" : "opacity-0"
              )}
            >
              {SITE_CONFIG.brand.name}
            </span>
          </a>
        </div>
      </div>
    </div>
  );
}
