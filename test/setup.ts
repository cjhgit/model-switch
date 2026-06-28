// Point modeluse at a throwaway sandbox before any module that reads these
// env vars is imported. config.ts evaluates APP_DIR/PROVIDERS_FILE at import
// time, so this must run via vitest setupFiles (before test files import).
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

const root = path.join(os.tmpdir(), "modeluse-vitest");
fs.rmSync(root, { recursive: true, force: true });
for (const sub of ["claude", "codex", "pi"]) {
  fs.mkdirSync(path.join(root, sub), { recursive: true });
}
process.env.MODELUSE_HOME = path.join(root, "mu");
process.env.MODELUSE_CLAUDE_DIR = path.join(root, "claude");
process.env.MODELUSE_CODEX_DIR = path.join(root, "codex");
process.env.MODELUSE_PI_DIR = path.join(root, "pi");
