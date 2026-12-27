const MASK = "***";

const RULES: [RegExp, string][] = [
  // user:password@host in addresses
  [/(:\/\/[^\s:/@]*:)[^\s@/]+@/g, `$1${MASK}@`],
  [/\b((?:bearer|basic)\s+)[\w.~+/=-]{8,}/gi, `$1${MASK}`],
  // DB_PASSWORD=x, "token": "x", and the same inside escaped JSON
  [
    /((?:password|passwd|pwd|secret|token|cookie|api[_-]?key|access[_-]?key|private[_-]?key)\\?["']?\s*[:=]\s*)(\\?"[^"]*|\\?'[^']*|[^\s,;&"'\\]+)/gi,
    `$1${MASK}`,
  ],
  // Recognisable without a name: JWTs, and keys of common services and of this dashboard
  [/\beyJ[\w-]{10,}(?:\.[\w-]*)*/g, MASK],
  [
    /\b(?:[sr]k_(?:live|test)_\w+|gh[pousr]_\w{20,}|github_pat_\w+|xox[a-z]-[\w-]+|sk-[\w-]{20,}|AKIA[0-9A-Z]{16}|sm_[0-9a-f]{16,})/g,
    MASK,
  ],
];

/** Hides what looks like a password or key. It cannot know every format. */
export function maskSecrets(line: string): string {
  return RULES.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), line);
}
