"use client";

import type { CSSProperties } from "react";
import { useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { RankieeTabIcon } from "@/components/practice/nav-icons";
import { PromptInput } from "@/components/practice/prompt-input";

interface ChatMessage {
  id: string;
  text: string;
}

const RANKIEE_DARK_THEME = {
  "--background": "#1d1d1d",
  "--foreground": "#fafafa",
  "--card": "#25252b",
  "--card-foreground": "#fafafa",
  "--muted": "#2b2b33",
  "--muted-foreground": "#a1a1aa",
  "--accent": "#32323c",
  "--accent-foreground": "#ffffff",
  "--primary": "#ffffff",
  "--primary-foreground": "#09090b",
  "--border": "rgba(255, 255, 255, 0.14)",
  "--ring": "rgba(255, 255, 255, 0.28)",
} as CSSProperties;

export function RankieeView() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const handlePromptSubmit = (value: string, meta: { attachments: File[] }) => {
    const trimmed = value.trim();
    const label =
      trimmed || (meta.attachments.length ? `Attached ${meta.attachments.length} image(s)` : "");
    if (!label) return;

    setMessages((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${prev.length}`,
        text: label,
      },
    ]);
  };

  return (
    <main
      data-testid="rankiee-page"
      style={RANKIEE_DARK_THEME}
      className="flex min-h-screen w-full justify-center bg-[#18181b] text-white"
    >
      <div className="flex min-h-screen w-full max-w-[460px] flex-col bg-[#1d1d1d] px-4 pt-4 pb-6">
        <header className="flex items-center justify-between">
          <Link
            href="/practice"
            aria-label="Back to practice"
            className="flex size-9 items-center justify-center rounded-full border border-white/15 text-white transition-colors hover:bg-white/[0.06]"
          >
            <ArrowLeft className="size-4.5" />
          </Link>

          <div className="flex items-center gap-2">
            <RankieeTabIcon active className="size-6 shrink-0" />
            <h1 className="text-[15px] font-bold tracking-tight text-white">Rankiee</h1>
          </div>

          <span className="size-9" aria-hidden="true" />
        </header>

        {/* Clean Empty Conversation Area (Renders Prompts Only When Submitted) */}
        <div
          data-testid="rankiee-messages"
          className="flex flex-1 flex-col justify-end space-y-2.5 py-6"
        >
          {messages.map((msg) => (
            <div
              key={msg.id}
              className="ml-auto max-w-[85%] rounded-2xl border border-white/10 bg-[#25252b] px-4 py-2.5 text-sm text-white"
            >
              <p>{msg.text}</p>
            </div>
          ))}
        </div>

        {/* Interactive Prompt Input Anchored Cleanly at Bottom */}
        <div className="w-full pt-2 pb-2">
          <PromptInput placeholder="Ask anything" onSubmit={handlePromptSubmit} />
        </div>
      </div>
    </main>
  );
}
