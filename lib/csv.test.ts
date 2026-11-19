// CSV cells must never open as a formula in Excel (Security.md rule 16). Run: npm test
import { test } from "node:test";
import { strictEqual as eq } from "node:assert";
import { csvCell, toCsv } from "./csv";

test("text that starts like a formula is turned into plain text", () => {
  eq(csvCell("=1+1"), `"'=1+1"`);
  eq(csvCell('=HYPERLINK("http://x","click")'), `"'=HYPERLINK(""http://x"",""click"")"`);
  eq(csvCell("+63 912"), `"'+63 912"`);
  eq(csvCell("-cmd"), `"'-cmd"`);
  eq(csvCell("@SUM(A1)"), `"'@SUM(A1)"`);
  eq(csvCell("\t=1"), `"'\t=1"`);
  eq(csvCell("\r=1"), `"'\r=1"`);
  eq(csvCell("\n=1"), `"'\n=1"`);
});

test("numbers, including negatives, stay numbers", () => {
  eq(csvCell(-500), `"-500"`);
  eq(csvCell(1234.5), `"1234.5"`);
  eq(csvCell("-500"), `"-500"`);
  eq(csvCell("-12.75"), `"-12.75"`);
  eq(csvCell(0), `"0"`);
});

test("ordinary text, quotes, empty values and non-Latin text are unchanged", () => {
  eq(csvCell("Rice 25kg"), `"Rice 25kg"`);
  eq(csvCell('5" pan'), `"5"" pan"`);
  eq(csvCell("a = b"), `"a = b"`);
  eq(csvCell(null), `""`);
  eq(csvCell(undefined), `""`);
  eq(csvCell(""), `""`);
  eq(csvCell("Piña ₱ 日本"), `"Piña ₱ 日本"`);
});

test("toCsv adds the BOM and Windows line ends", () => {
  eq(toCsv([["a", 1], ["=b", -2]]), `﻿"a","1"\r\n"'=b","-2"`);
});
