import pc from "picocolors";

export const log = {
  ok: (m: string): void => console.log(`${pc.green("✔")} ${m}`),
  warn: (m: string): void => console.log(`${pc.yellow("!")} ${m}`),
  err: (m: string): void => console.error(`${pc.red("✖")} ${m}`),
  info: (m: string): void => console.log(`${pc.cyan("•")} ${m}`),
  dim: (m: string): void => console.log(pc.dim(m)),
  raw: (m: string): void => console.log(m),
};

/** Strip trailing slashes. */
export function trimSlash(s: string): string {
  return s.replace(/\/+$/, "");
}

/** Turn an arbitrary provider name into a safe id segment. */
export function slug(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function prettyJson(v: unknown): string {
  return JSON.stringify(v, null, 2);
}

/** Mask all but the last few chars of a secret for display. */
export function maskSecret(s: string | undefined): string {
  if (!s) return pc.dim("(none)");
  if (s.length <= 8) return "*".repeat(s.length);
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
}
