// Password reset helpers. Run: npm test
import { test } from "node:test";
import { strictEqual as eq } from "node:assert";
import { RESET_SENT_TEXT, newPasswordProblem, resetTokenFrom } from "./password-reset";

test("the reset token is read only from a recovery link", () => {
  eq(resetTokenFrom("?token_hash=abc&type=recovery"), "abc");
  eq(resetTokenFrom("?token_hash=abc&type=signup"), null);
  eq(resetTokenFrom(""), null);
});

test("a new password needs 6 characters and the same text twice", () => {
  eq(newPasswordProblem("", ""), "Enter a new password of at least 6 characters.");
  eq(newPasswordProblem("12345", "12345"), "Enter a new password of at least 6 characters.");
  eq(newPasswordProblem("secret1", "secret2"), "The two passwords are not the same.");
  eq(newPasswordProblem("secret1", "secret1"), null);
});

test("the reset request always shows the same message, account or not", () => {
  eq(RESET_SENT_TEXT, "If an account uses this email, a reset link is on its way. It works once and expires in 1 hour. Check your spam folder too.");
});
