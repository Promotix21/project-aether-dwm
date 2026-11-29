// Bounded literal redaction for secrets handed to this server run. It matches the raw value and
// its base64 and URL-encoded forms only; transformed or split copies get through, and redacting
// later never undoes exposure that already happened. Global because the call sites are plain
// functions; with nothing registered every function returns at once.

/** Shorter values match too much ordinary text; they are left to the user's care and documented. */
export const MIN_SECRET_LITERAL_LENGTH = 8;
/** Bounds the cost of one scan: at most this many live values, three forms each. */
export const MAX_SECRET_LITERALS = 64;
const MAX_LITERAL_LENGTH = 4096;

export const SECRET_LITERAL_PLACEHOLDER = "[secret withheld]";

interface Entry {
  readonly forms: ReadonlyArray<string>;
  readonly expiresAt: number;
}

const entries = new Map<string, Entry>();
let formsCache: ReadonlyArray<string> | null = null;

const formsOf = (value: string): ReadonlyArray<string> => {
  const forms = new Set<string>([value]);
  const bytes = Buffer.from(value, "utf8");
  forms.add(bytes.toString("base64"));
  forms.add(bytes.toString("base64url"));
  const unpadded = bytes.toString("base64").replace(/=+$/, "");
  if (unpadded.length >= MIN_SECRET_LITERAL_LENGTH) forms.add(unpadded);
  const encoded = encodeURIComponent(value);
  if (encoded !== value) forms.add(encoded);
  return [...forms].filter((form) => form.length >= MIN_SECRET_LITERAL_LENGTH);
};

/** Drops values past their expiry. The caller supplies the time, so this stays a plain function. */
export function pruneSecretLiterals(now: number): void {
  for (const [key, entry] of entries) {
    if (entry.expiresAt <= now) {
      entries.delete(key);
      formsCache = null;
    }
  }
}

const isRedactableSecretLiteral = (value: string): boolean =>
  value.length >= MIN_SECRET_LITERAL_LENGTH && value.length <= MAX_LITERAL_LENGTH;

/** Starts redacting `value` until `expiresAt` (epoch ms). `key` makes a repeat call replace itself. */
export function registerSecretLiteral(
  key: string,
  value: string,
  expiresAt: number,
  now: number,
): void {
  if (!isRedactableSecretLiteral(value)) return;
  pruneSecretLiterals(now);
  if (!entries.has(key) && entries.size >= MAX_SECRET_LITERALS) {
    let oldestKey: string | undefined;
    let oldest = Number.POSITIVE_INFINITY;
    for (const [candidate, entry] of entries) {
      if (entry.expiresAt < oldest) {
        oldest = entry.expiresAt;
        oldestKey = candidate;
      }
    }
    if (oldestKey !== undefined) entries.delete(oldestKey);
  }
  entries.set(key, { forms: formsOf(value), expiresAt });
  formsCache = null;
}

/** Test seam. */
export function clearSecretLiterals(): void {
  entries.clear();
  formsCache = null;
}

export function secretLiteralCount(): number {
  return entries.size;
}

const liveForms = (): ReadonlyArray<string> => {
  if (entries.size === 0) return [];
  if (formsCache === null) {
    formsCache = [...entries.values()]
      .flatMap((entry) => entry.forms)
      .toSorted((left, right) => right.length - left.length);
  }
  return formsCache;
};

/** Replaces every registered value, and its encoded forms, in `text`. */
export function redactSecretLiterals(text: string): string {
  const forms = liveForms();
  if (forms.length === 0 || text.length < MIN_SECRET_LITERAL_LENGTH) return text;
  let result = text;
  for (const form of forms) {
    if (result.includes(form)) result = result.split(form).join(SECRET_LITERAL_PLACEHOLDER);
  }
  return result;
}

/**
 * Walks plain JSON-like data and redacts its strings. Returns the same reference when nothing
 * matched, so the common case allocates nothing.
 */
export function redactSecretLiteralsDeep<A>(value: A): A {
  if (liveForms().length === 0) return value;
  return walk(value, 0) as A;
}

const MAX_DEPTH = 40;

function walk(value: unknown, depth: number): unknown {
  if (typeof value === "string") return redactSecretLiterals(value);
  if (value === null || typeof value !== "object" || depth > MAX_DEPTH) return value;
  if (Array.isArray(value)) {
    let changed: Array<unknown> | undefined;
    for (let index = 0; index < value.length; index += 1) {
      const next = walk(value[index], depth + 1);
      if (next !== value[index]) {
        changed ??= value.slice();
        changed[index] = next;
      }
    }
    return changed ?? value;
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return value;
  let changed: Record<string, unknown> | undefined;
  for (const [key, child] of Object.entries(value)) {
    const next = walk(child, depth + 1);
    if (next !== child) {
      changed ??= { ...(value as Record<string, unknown>) };
      changed[key] = next;
    }
  }
  return changed ?? value;
}
