// Canonical form of an applicant email, for identity checks only.
// Two spellings that reach the same inbox must count as one person:
//   - `name+tag@example.com` -> `name@example.com` (plus-addressing
//     delivers to the same inbox almost everywhere, and for an
//     application form the +variant IS the same person)
//   - Gmail dots are ignored by Google, and googlemail.com is Gmail:
//     `j.ohn.smith@googlemail.com` -> `johnsmith@gmail.com`
// This is NOT a general email normaliser — it is used where an address
// identifies a person (duplicate/member guards, per-email rate limits,
// status lookup). sanitizeEmail itself is unchanged.
export function canonicalEmail(value: string): string {
  const trimmed = value.trim().toLowerCase();
  const at = trimmed.lastIndexOf("@");
  if (at <= 0 || at === trimmed.length - 1) return trimmed;

  let local = trimmed.slice(0, at);
  let domain = trimmed.slice(at + 1);

  // Plus-addressing: everything after the first + is a tag, not an identity.
  const plus = local.indexOf("+");
  if (plus >= 0) local = local.slice(0, plus);

  // googlemail.com is Gmail under another name.
  if (domain === "googlemail.com") domain = "gmail.com";

  // Google ignores dots in the local part of Gmail addresses.
  if (domain === "gmail.com") local = local.replace(/\./g, "");

  return `${local}@${domain}`;
}
