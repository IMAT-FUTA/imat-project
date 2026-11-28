-- 2026-11-29: wiki content as Markdown + per-photo captions on evidence.
-- Wiki pages stored content as TipTap JSON built from a plain textarea whose
-- line breaks were stripped at save (sanitizePlainText), so every page
-- rendered as one cramped paragraph. content_markdown keeps the author's
-- structure (headings, lists, paragraphs) and renders through the same
-- Markdown renderer news uses. Legacy rows keep rendering via their TipTap
-- JSON fallback; the backfill below moves their text across.
alter table public.wiki_pages
  add column if not exists content_markdown text;

alter table public.evidence_gallery
  add column if not exists before_caption text,
  add column if not exists after_caption text;

-- Backfill: convert legacy TipTap JSON paragraphs to Markdown-ish text
-- (paragraphs joined by blank lines) for rows that have no Markdown yet.
update public.wiki_pages
set content_markdown = (
  select string_agg(coalesce(node -> 'content' -> 0 ->> 'text', ''), E'\n\n')
  from jsonb_array_elements(coalesce(content_tiptap_json -> 'content', '[]'::jsonb)) as node
  where node ->> 'type' = 'paragraph'
)
where content_markdown is null
  and content_tiptap_json is not null
  and content_tiptap_json -> 'content' is not null;
