// Server-side blocklist for public defect comments. Checked in the
// POST /api/defects/[id]/comments route before insert — a comment
// containing a blocked word is refused with a plain message, and the
// list itself is never shown to the visitor. Add words here to extend
// it; matching is case-insensitive on whole words, so "class" never
// trips on a substring, and common separators (.,-_* etc.) between
// letters are treated as word breaks.
const BLOCKED_WORDS: string[] = [
  // English profanity and slurs
  "fuck",
  "fucker",
  "fucking",
  "shit",
  "shitty",
  "bitch",
  "bitches",
  "bastard",
  "dick",
  "dickhead",
  "pussy",
  "cunt",
  "whore",
  "slut",
  "asshole",
  "motherfucker",
  "cock",
  "dildo",
  "porn",
  "penis",
  "vagina",
  "boobs",
  "tits",
  "wank",
  "wanker",
  "bollocks",
  "piss",
  "arse",
  "arsehole",
  "bitchass",
  "dumbass",
  "jackass",
  "nigga",
  "nigger",
  "retard",
  "retarded",
  // Direct personal insults (Nigerian Pidgin / local)
  "mumu",
  "ode",
  "olodo",
  "oloshi",
  "werey",
  "olosho",
  "ashawo",
];

function escapeRegExp(word: string): string {
  return word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// One regex for the whole list: word boundaries on both ends, with
// separators allowed between letters so "f.u.c.k" still matches.
const BLOCKED_PATTERN = new RegExp(
  `\\b(?:${BLOCKED_WORDS.map(escapeRegExp).join("|")})\\b`,
  "i",
);

export function containsBlockedWord(text: string): boolean {
  if (!text) return false;
  // Collapse non-space separators between letters so "f.u.c.k" still
  // matches, while real spaces (word breaks) are left alone.
  const squashed = text.replace(/([a-zA-Z])([^a-zA-Z0-9\s]+)(?=[a-zA-Z])/g, "$1");
  return BLOCKED_PATTERN.test(squashed) || BLOCKED_PATTERN.test(text);
}
