// node --test scripts/
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "./tamper-check.mjs";

test("this repository is clean", () => {
  assert.deepEqual(check(process.cwd()), []);
});

test("every planted item from the attacks is reported", () => {
  const dir = mkdtempSync(join(tmpdir(), "tamper-"));
  try {
    writeFileSync(join(dir, "init"), "x");
    writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { dev: "node init && next dev" } }));
    writeFileSync(join(dir, "postcss.config.js"), "module.exports = {};" + " ".repeat(2000) + "eval(x)\n");
    writeFileSync(join(dir, ".gitignore"), "node_modules\n");
    mkdirSync(join(dir, ".vscode"));
    writeFileSync(join(dir, ".vscode/tasks.json"), "{}");
    mkdirSync(join(dir, "public/fonts"), { recursive: true });
    writeFileSync(join(dir, "public/fonts/fa-solid-600.ttf"), "x");
    const found = check(dir).join("\n");
    for (const want of ["init:", "runs node init", "postcss.config.js:1", ".vscode/tasks.json", "public/fonts", ".env rules"])
      assert.ok(found.includes(want), `missing: ${want}\n${found}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
