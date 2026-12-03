// Looks for what the November 2026 attacks planted (13, 17, 24 and 29 Nov force-pushes). Run before any pull or
// merge, and in CI on every push:  node scripts/tamper-check.mjs   (exit 1 and the file names when something is found)
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const MAX_LINE = 1000; // the attacks hid a 31,000-character line in postcss.config.js
const CONFIG = /^(package\.json|\.gitignore|tsconfig.*\.json|.*\.config\.[cm]?[jt]s)$/;

export function check(root) {
  const found = [];
  const has = (p) => existsSync(join(root, p));
  for (const f of ["init", "init.js"]) if (has(f)) found.push(`${f}: a loader file at the project root`);
  if (has("package.json")) {
    const scripts = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts ?? {};
    for (const [name, cmd] of Object.entries(scripts)) if (/\bnode\s+init\b/.test(cmd)) found.push(`package.json: script "${name}" runs node init`);
  }
  for (const f of readdirSync(root)) {
    if (!CONFIG.test(f)) continue;
    readFileSync(join(root, f), "utf8").split("\n").forEach((line, i) => {
      if (line.length > MAX_LINE) found.push(`${f}:${i + 1}: a ${line.length}-character line`);
    });
  }
  if (has(".vscode/tasks.json")) found.push(".vscode/tasks.json: runs a command when the folder is opened");
  if (has("public/fonts") && readdirSync(join(root, "public/fonts")).length) found.push("public/fonts: font files (the attacks hid a payload there)");
  if (has(".gitignore") && !/^\.env/m.test(readFileSync(join(root, ".gitignore"), "utf8"))) found.push(".gitignore: the .env rules are missing");
  return found;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const found = check(process.cwd());
  for (const f of found) console.error(`TAMPER: ${f}`);
  console.log(found.length ? `${found.length} problem(s) found. Do not run npm scripts or open this folder in VS Code.` : "Tamper check: clean.");
  process.exit(found.length ? 1 : 0);
}
