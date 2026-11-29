"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { MessageCircleQuestion, Send, Trash2, X } from "lucide-react";
import {
  CHAT_FALLBACK_ANSWER,
  CHAT_GREETING_ANSWER,
  CHAT_HELP_ANSWER,
  CHAT_SUGGESTIONS,
  CHAT_THANKS_ANSWER,
  findChatAnswer,
  isChatGreeting,
  isChatHelp,
  isChatThanks,
} from "./chatbotAnswers";

type ChatMessage = {
  id: number;
  role: "user" | "bot";
  content: ReactNode;
};

/**
 * Floating help bot. Rule-based answers only (see chatbotAnswers.tsx) — no
 * LLM, no network calls. The button is draggable (same pointer pattern as
 * the directions pill: a drag over 6px does not count as a tap, position is
 * clamped to the viewport). Its initial spot sits 88px from the bottom so it
 * clears the fixed History button on /newsroom and /issues (whose top edge
 * is ~70px up on desktop, ~54px on phones); the panel sits 24px above the
 * button's top edge, the same gap as before the move. The panel is roomy —
 * near full-width on phones, 420px on desktop — and open/closed lives in
 * component state only, so it lasts the current visit and resets on a fresh
 * load. The header has a clear control that resets the conversation to the
 * greeting + suggestion chips.
 *
 * Mounted in SiteShell, so it is visible on public pages, portal routes and
 * the dashboard alike — members need directions to things too, and the
 * button drags out of the way when it covers something.
 */
export function Chatbot() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const movedRef = useRef(false);
  const idRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Welcome message on first open.
  useEffect(() => {
    if (open && messages.length === 0) {
      setMessages([{ id: idRef.current++, role: "bot", content: CHAT_GREETING_ANSWER }]);
    }
  }, [open, messages.length]);

  // Keep the latest message in view.
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages]);

  // Escape closes the panel.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open ]);

  // Focus the input when the panel opens.
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open ]);

  const answerFor = (question: string): ReactNode => {
    const ruleAnswer = findChatAnswer(question);
    if (ruleAnswer) return ruleAnswer;
    if (isChatGreeting(question)) return CHAT_GREETING_ANSWER;
    if (isChatHelp(question)) return CHAT_HELP_ANSWER;
    if (isChatThanks(question)) return CHAT_THANKS_ANSWER;
    return CHAT_FALLBACK_ANSWER;
  };

  const send = (text: string) => {
    const question = text.trim();
    if (!question) return;
    setMessages((current) => [
      ...current,
      { id: idRef.current++, role: "user", content: question },
      { id: idRef.current++, role: "bot", content: answerFor(question) },
    ]);
    setInput("");
  };

  // Start afresh: back to the greeting + suggestion chips. State-only, so
  // nothing is lost beyond this visit's chat — no confirm needed.
  const clearChat = () => {
    setMessages([{ id: idRef.current++, role: "bot", content: CHAT_GREETING_ANSWER }]);
  };

  const onButtonDragStart = (event: React.PointerEvent) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const el = event.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    const startLeft = rect.left;
    const startTop = rect.top;
    movedRef.current = false;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (Math.abs(dx) + Math.abs(dy) > 6) movedRef.current = true;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const x = Math.min(Math.max(startLeft + dx, 8), Math.max(8, vw - rect.width - 8));
      const y = Math.min(Math.max(startTop + dy, 8), Math.max(8, vh - rect.height - 8));
      setPos({ x, y });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const onButtonClick = () => {
    if (movedRef.current) return;
    setOpen((current) => !current);
  };

  // Initial spot: 88px from the bottom clears the fixed History button on
  // /newsroom and /issues (top edge ~70px up on desktop, ~54px on phones),
  // leaving an 18px+ gap. A dragged position overrides this and is kept
  // exactly where the user put it.
  const buttonStyle: React.CSSProperties = pos
    ? { left: pos.x, top: pos.y }
    : { right: 16, bottom: 88 };

  return (
    <>
      <button
        type="button"
        onPointerDown={onButtonDragStart}
        onClick={onButtonClick}
        aria-label={open ? "Close help chat" : "Ask IMAT — help chatbot"}
        aria-expanded={open}
        style={buttonStyle}
        className="fixed z-40 flex h-14 w-14 cursor-grab touch-none select-none items-center justify-center rounded-full bg-primary text-white shadow-lg shadow-black/30 transition-transform hover:scale-105 active:cursor-grabbing"
      >
        {open ? <X size={24} /> : <MessageCircleQuestion size={24} />}
      </button>

      {open && (
        <section
          role="dialog"
          aria-label="Ask IMAT — help chatbot"
          className="fixed inset-x-3 bottom-[168px] z-[55] flex h-[min(560px,68vh)] flex-col overflow-hidden rounded-xl border border-soft bg-bg2 shadow-2xl shadow-black/40 sm:inset-x-auto sm:right-4 sm:w-[min(420px,calc(100vw-2rem))]"
        >
          <header className="flex shrink-0 items-center gap-2 border-b border-soft bg-surfaceStrong px-3 py-2.5">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/15 text-primary">
              <MessageCircleQuestion size={14} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold text-textDefault">Ask IMAT</span>
              <span className="block text-[11px] font-semibold text-text3">
                Answers from this site — no guessing
              </span>
            </span>
            <button
              type="button"
              onClick={clearChat}
              disabled={messages.length <= 1}
              aria-label="Clear chat"
              title="Clear chat"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text2 transition-colors hover:bg-bg3 hover:text-textDefault disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-text2"
            >
              <Trash2 size={16} />
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close chat"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text2 transition-colors hover:bg-bg3 hover:text-textDefault"
            >
              <X size={16} />
            </button>
          </header>

          <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
            {messages.map((message) => (
              <div
                key={message.id}
                className={
                  message.role === "user"
                    ? "ml-auto w-fit max-w-[85%] rounded-xl rounded-br-sm bg-primary px-3 py-2 text-sm leading-relaxed text-white"
                    : "mr-auto w-fit max-w-[92%] rounded-xl rounded-bl-sm border border-soft bg-surfaceStrong px-3 py-2 text-sm leading-relaxed text-textDefault"
                }
              >
                {message.content}
              </div>
            ))}
            {messages.length <= 1 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {CHAT_SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => send(suggestion)}
                    className="rounded-full border border-soft bg-surfaceStrong px-3 py-1.5 text-xs font-semibold text-text2 transition-colors hover:border-primary hover:text-primary"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            )}
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              send(input);
            }}
            className="flex shrink-0 gap-2 border-t border-soft bg-surfaceStrong p-2.5"
          >
            <input
              ref={inputRef}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Ask about the site…"
              aria-label="Ask a question"
              className="min-w-0 flex-1 rounded-md border border-soft bg-bg2 px-3 py-2 text-sm text-textDefault outline-none placeholder:text-text3 focus:border-primary"
            />
            <button
              type="submit"
              aria-label="Send"
              className="inline-flex shrink-0 items-center justify-center rounded-md bg-primary px-3 py-2 text-white transition-opacity hover:opacity-90"
            >
              <Send size={16} />
            </button>
          </form>
        </section>
      )}
    </>
  );
}
