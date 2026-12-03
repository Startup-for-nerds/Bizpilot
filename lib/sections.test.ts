// Menu section addresses (/#reports). Run: npm test
import { test } from "node:test";
import { strictEqual as eq } from "node:assert";
import { sectionFromHash, sectionSlug } from "./sections";

test("each section name has a plain address", () => {
  eq(sectionSlug("Products & Services"), "products-services");
  eq(sectionSlug("Overview"), "overview");
});

test("the address picks a section this person may open, otherwise Overview", () => {
  eq(sectionFromHash("#reports", ["Overview", "Reports"]), "Reports");
  eq(sectionFromHash("#reports", ["Overview", "Sales"]), "Overview");
  eq(sectionFromHash("", ["Overview", "Sales"]), "Overview");
  eq(sectionFromHash("#nonsense", ["Overview", "Sales"]), "Overview");
  eq(sectionFromHash("#Products-Services", ["Overview", "Products & Services"]), "Products & Services");
});
