"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { NotchNavbar } from "@/components/layout/header/notch-navbar";
import { ScrolledNavbar } from "@/components/layout/header/scrolled-navbar";
import { SITE_CONFIG } from "@/config/site";
import { cn } from "@/lib/utils";

interface SiteHeaderProps {
  pillVisible: boolean;
  logoReady: boolean;
}

export function SiteHeader({ pillVisible, logoReady }: SiteHeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [pastHero, setPastHero] = useState(false);
  const prevScrolledRef = useRef(false);
  const prevPastHeroRef = useRef(false);

  useEffect(() => {
    const handleScroll = () => {
      const scrolled = window.scrollY > 48;
      const heroEl = document.getElementById("top");
      const heroBottom = heroEl ? heroEl.getBoundingClientRect().bottom : 0;
      const isPastHero = heroEl ? heroBottom <= 78 : false;

      if (scrolled !== prevScrolledRef.current) {
        prevScrolledRef.current = scrolled;
        setIsScrolled(scrolled);
        setMobileMenuOpen(false);
      }
      if (isPastHero !== prevPastHeroRef.current) {
        prevPastHeroRef.current = isPastHero;
        setPastHero(isPastHero);
        if (isPastHero) {
          setMobileMenuOpen(false);
        }
      }
    };

    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("resize", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("resize", handleScroll);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <header className="pointer-events-none fixed top-0 right-0 left-0 z-40 flex flex-col items-center">
      <NotchNavbar
        isScrolled={isScrolled || pastHero}
        pillVisible={pillVisible}
        logoReady={logoReady}
        mobileMenuOpen={mobileMenuOpen}
        onToggleMobileMenu={() => setMobileMenuOpen((prev) => !prev)}
      />

      <ScrolledNavbar
        isScrolled={isScrolled && !pastHero}
        mobileMenuOpen={mobileMenuOpen}
        onToggleMobileMenu={() => setMobileMenuOpen((prev) => !prev)}
      />

      {/* Mobile Drawer (shared for top and scrolled mobile menus) */}
      {mobileMenuOpen && !pastHero && (
        <div
          data-testid="mobile-nav-drawer"
          className={cn(
            "pointer-events-auto fixed left-1/2 z-50 w-[calc(100%-2rem)] max-w-xs -translate-x-1/2 rounded-2xl bg-white p-3.5 text-zinc-900 shadow-2xl ring-1 ring-black/10 lg:hidden",
            isScrolled ? "top-22" : "top-26"
          )}
        >
          <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
            {SITE_CONFIG.navLinks.map((link) => (
              <a
                key={link.label}
                href={link.href}
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-xl px-3.5 py-2.5 text-sm font-semibold text-zinc-800 transition-colors hover:bg-zinc-100 hover:text-black"
              >
                {link.label}
              </a>
            ))}
            <Link
              href="/login"
              onClick={() => setMobileMenuOpen(false)}
              className="mt-1 rounded-xl bg-zinc-950 px-3.5 py-2.5 text-center text-sm font-semibold text-white transition-colors hover:bg-[#e60099]"
            >
              Login
            </Link>
          </nav>
        </div>
      )}
    </header>
  );
}
