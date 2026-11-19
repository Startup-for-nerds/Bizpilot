// How a profit margin reads on the Profit & loss report. Run: npm test
import { test } from "node:test";
import { strictEqual as eq } from "node:assert";
import { marginText } from "./profit";

test("no margin (no sales) shows a dash", () => {
  eq(marginText(null), "—");
});

test("ordinary margins show as a percentage, including losses smaller than sales", () => {
  eq(marginText(12.5), "12.5%");
  eq(marginText(-99.9), "-99.9%");
});

test("a loss as big as sales, or bigger, is said in words instead of a huge percentage", () => {
  eq(marginText(-100), "loss equal to sales");
  eq(marginText(-34433.3), "loss bigger than sales");
});
