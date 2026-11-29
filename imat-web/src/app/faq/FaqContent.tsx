"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import { GooeyInput } from "@/components/ui/gooey-input";
import { FAQ_ENTRIES } from "./questions";

function plainText(node: unknown): string {
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(plainText).join("");
  if (node && typeof node === "object" && "props" in node) {
    const props = (node as { props?: { children?: unknown } }).props;
    return plainText(props?.children);
  }
  return "";
}

export default function FaqContent() {
  const [filter, setFilter] = useState("");

  const visible = useMemo(() => {
    const query = filter.trim().toLowerCase();
    if (!query) return FAQ_ENTRIES;
    return FAQ_ENTRIES.filter(
      (entry) =>
        entry.question.toLowerCase().includes(query) ||
        plainText(entry.answer).toLowerCase().includes(query),
    );
  }, [filter]);

  const copyQuestionLink = async (id: string) => {
    const url = `${window.location.origin}/faq#${id}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link to this question copied.");
    } catch {
      toast.error("Could not copy the link.");
    }
  };

  return (
    <>
      <div className="mb-6">
        <GooeyInput
          placeholder="Filter questions — try “report” or “join”…"
          ariaLabel="Filter questions"
          value={filter}
          onChange={setFilter}
          onSearch={setFilter}
        />
      </div>

      {visible.length === 0 ? (
        <div className="rounded-xl border border-borderDark border-dashed bg-surface p-8 text-center text-text3">
          <p>No questions matched &ldquo;{filter.trim()}&rdquo;.</p>
          <button
            type="button"
            onClick={() => setFilter("")}
            className="mt-4 text-sm font-semibold text-primary hover:underline"
          >
            Clear filter
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {visible.map((entry) => (
            <section key={entry.id} id={entry.id} className="scroll-mt-28">
              <h2 className="group flex items-center gap-2">
                {entry.question}
                <button
                  type="button"
                  onClick={() => void copyQuestionLink(entry.id)}
                  className="rounded px-1 text-sm font-normal text-text3 opacity-0 transition-opacity hover:text-primary focus:opacity-100 group-hover:opacity-100"
                  title="Copy a link to this question"
                  aria-label={`Copy a link to: ${entry.question}`}
                >
                  #
                </button>
              </h2>
              <p>{entry.answer}</p>
            </section>
          ))}
        </div>
      )}

      <div className="mt-10 rounded-xl border border-primary/25 bg-primary/5 p-6 text-center">
        <p className="font-black text-textDefault">Still stuck?</p>
        <p className="mt-1 text-sm text-text2">Ask us directly — we reply to every message.</p>
        <Link
          href="/about#contact"
          className="mt-4 inline-block rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:brightness-110"
        >
          Contact the team →
        </Link>
      </div>
    </>
  );
}
