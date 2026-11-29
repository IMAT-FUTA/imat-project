// Long comment bodies collapse: only the first chunk shows, "Read more"
// reveals the next chunk, "Show less" collapses back. Chunks slice the
// plain body text (line breaks intact — the text renders with
// whitespace-pre-wrap) and never cut a word in half when a nearby space
// allows a clean break.

export const COMMENT_CHUNK_SIZE = 280;

export function chunkCommentBody(body: string, size: number = COMMENT_CHUNK_SIZE): string[] {
  if (body.length <= size) return [body];
  const chunks: string[] = [];
  let start = 0;
  while (start < body.length) {
    if (body.length - start <= size) {
      chunks.push(body.slice(start));
      break;
    }
    let end = start + size;
    // The boundary is inside a word when neither side of it is
    // whitespace — step back to the last space or newline before it.
    if (!/\s/.test(body[end] ?? "") && !/\s/.test(body[end - 1] ?? "")) {
      const windowStart = Math.max(start, end - 60);
      let breakAt = -1;
      for (let i = end - 1; i >= windowStart; i--) {
        if (/\s/.test(body[i])) {
          breakAt = i;
          break;
        }
      }
      if (breakAt > start) end = breakAt + 1;
    }
    chunks.push(body.slice(start, end));
    start = end;
  }
  return chunks;
}
