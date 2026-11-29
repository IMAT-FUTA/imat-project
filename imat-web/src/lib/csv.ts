// Shared CSV helpers for the export routes (same pattern as the
// applications export: RFC 4180 escaping + UTF-8 BOM so Excel opens the
// file with the right encoding).

// RFC 4180 field escaping: wrap in double quotes when the value contains
// a comma, quote or newline, and double any quotes inside.
export function csvField(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function formatDateCsv(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

/** Join header + rows into a BOM-prefixed CSV string (CRLF line endings). */
export function buildCsv(headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>): string {
  const lines = [
    headers.map(csvField).join(","),
    ...rows.map((row) => row.map(csvField).join(",")),
  ];
  return "\uFEFF" + lines.join("\r\n");
}
