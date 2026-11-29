import { redactSecretLiterals } from "../secrets/secretLiterals.ts";

export interface SecretPattern {
  readonly id: string;
  readonly label: string;
  readonly pattern: RegExp;
  readonly severity: "critical" | "high" | "medium";
}

// High-signal patterns only; a noisy detector trains people to ignore it.
const SECRET_PATTERNS: ReadonlyArray<SecretPattern> = [
  {
    id: "private-key",
    label: "Private key block",
    pattern:
      /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END[^-]*-----|$)/g,
    severity: "critical",
  },
  {
    id: "aws-access-key",
    label: "AWS access key ID",
    pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    severity: "critical",
  },
  {
    id: "github-token",
    label: "GitHub token",
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/g,
    severity: "critical",
  },
  {
    id: "stripe-live-key",
    label: "Stripe live secret key",
    pattern: /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}\b/g,
    severity: "critical",
  },
  {
    id: "anthropic-key",
    label: "Anthropic API key",
    pattern: /\bsk-ant-[A-Za-z0-9_-]{30,}\b/g,
    severity: "critical",
  },
  {
    id: "openai-key",
    label: "OpenAI API key",
    pattern: /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}\b/g,
    severity: "critical",
  },
  {
    id: "slack-token",
    label: "Slack token",
    pattern: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g,
    severity: "high",
  },
  {
    id: "google-api-key",
    label: "Google API key",
    pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g,
    severity: "high",
  },
  {
    id: "jwt",
    label: "JSON Web Token",
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    severity: "medium",
  },
  {
    id: "assigned-secret",
    label: "Hard-coded credential assignment",
    pattern:
      /\b(?:api[_-]?key|secret[_-]?key|client[_-]?secret|access[_-]?token|auth[_-]?token|password|passwd)\b["']?\s*[:=]\s*["']([^"'\s$<>{}]{12,})["']/gi,
    severity: "high",
  },
];

export const redact = (text: string): string => {
  let out = redactSecretLiterals(text);
  for (const { id, pattern } of SECRET_PATTERNS) {
    out = out.replace(pattern, `[redacted:${id}]`);
  }
  return out;
};

export interface SecretMatch {
  readonly patternId: string;
  readonly label: string;
  readonly severity: SecretPattern["severity"];
  readonly line: number;
  /** The matched line with the secret replaced; the raw value is never returned. */
  readonly redactedLine: string;
}

const PLACEHOLDER =
  /(?:example|placeholder|changeme|your[_-]|xxxx|dummy|test|fake|sample|<|\*\*\*)/i;

export const findSecrets = (text: string): ReadonlyArray<SecretMatch> => {
  const matches: Array<SecretMatch> = [];
  const lines = text.split("\n");
  for (const secret of SECRET_PATTERNS) {
    secret.pattern.lastIndex = 0;
    for (const match of text.matchAll(secret.pattern)) {
      const value = match[1] ?? match[0];
      if (secret.id === "assigned-secret" && PLACEHOLDER.test(value)) continue;
      const line = text.slice(0, match.index).split("\n").length;
      matches.push({
        patternId: secret.id,
        label: secret.label,
        severity: secret.severity,
        line,
        redactedLine: redact(lines[line - 1] ?? "").slice(0, 240),
      });
    }
  }
  return matches;
};
