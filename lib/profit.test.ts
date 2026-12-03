// How a profit margin reads on the Profit & loss report. Run: npm test
import { test } from "node:test";
import { strictEqual as eq } from "node:assert";
import { marginText } from "./profit";

test("no margin (no sales) shows a dash", () => {
  eq(marginText(null), "—");
});

test("ordinary margins show as a percentage, including losses smaller than sales", () => {
  eq(marginText(12.5), "12.5%");
  eq(marginText(-99.9), "\u221299.9%");
});

test("a loss as big as sales, or bigger, is said in words instead of a huge percentage", () => {
  eq(marginText(-100), "loss equal to sales");
  eq(marginText(-34433.3), "loss bigger than sales");
});

test("a suffix such as ' of sales' follows a percentage, but not the words for a big loss", () => {
  eq(marginText(12.5, " of sales"), "12.5% of sales");
  eq(marginText(-34433.3, " of sales"), "loss bigger than sales");
  eq(marginText(-100, " of sales"), "loss equal to sales");
});
