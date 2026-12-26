import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { SITE_CONFIG } from "@/config/site";

export function HeroSection() {
  return (
    <div id="top" className="bg-white px-3 pt-2.5 pb-4 sm:px-4 sm:pt-3 sm:pb-6">
      <section className="relative flex min-h-[calc(100vh-26px)] flex-col items-center justify-center overflow-hidden rounded-[28px] bg-[#020105] bg-[url('/images/hero-bg.png')] bg-cover bg-center bg-no-repeat px-4 pt-28 pb-20 text-center sm:rounded-[34px] sm:px-6 sm:pt-32 sm:pb-24">
        <div className="relative z-10 mx-auto flex max-w-2xl flex-col items-center">
          {/* Mixed Geometric Sans + Editorial Italic Serif Headline */}
          <h1 className="text-[2.35rem] leading-[1.02] font-bold tracking-[-0.035em] text-white min-[400px]:text-[2.75rem] sm:text-7xl sm:leading-[0.98]">
            <span className="block">{SITE_CONFIG.hero.headlineLine1}</span>
            <span className="mt-1.5 block font-serif text-[2.6rem] leading-[0.96] font-normal tracking-[-0.015em] italic min-[400px]:text-[3rem] sm:mt-1 sm:text-[5.25rem]">
              {SITE_CONFIG.hero.headlineLine2}
            </span>
          </h1>

          <Link
            href="/login"
            data-testid="hero-login-button"
            className="group relative mt-7 inline-flex items-center gap-3 overflow-hidden rounded-full bg-white py-1.5 pr-1.5 pl-5 text-[14px] font-semibold text-zinc-950 shadow-none transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-[#e60099] sm:mt-9 sm:pl-5.5 sm:text-[15px]"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 right-1.5 size-8 -translate-y-1/2 rounded-full bg-[#e60099] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[13] sm:size-9"
            />
            <span className="relative z-10 whitespace-nowrap transition-colors duration-300 group-hover:text-white">
              Login
            </span>
            <span
              aria-hidden="true"
              className="relative z-10 flex size-8 items-center justify-center rounded-full text-white sm:size-9"
            >
              <ArrowUpRight className="size-4 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:rotate-45" />
            </span>
          </Link>
        </div>
      </section>
    </div>
  );
}
