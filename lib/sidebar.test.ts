// The computer sidebar setting (full or icons). Run: npm test
import { test } from "node:test";
import { strictEqual as eq } from "node:assert";
import { parseSidebar } from "./sidebar";

test("the sidebar is full unless icons was chosen", () => {
  eq(parseSidebar("icons"), "icons");
  eq(parseSidebar("full"), "full");
  eq(parseSidebar(undefined), "full");
  eq(parseSidebar("x"), "full");
});
