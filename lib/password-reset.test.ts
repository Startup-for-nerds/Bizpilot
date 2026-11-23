// Password reset helpers. Run: npm test
import { test } from "node:test";
import { strictEqual as eq } from "node:assert";
import { PASSWORD_MIN, RESET_SENT_TEXT, WEAK_PASSWORD_NOTICE, newPasswordProblem, passwordProblem, resetTokenFrom } from "./password-reset";

test("the reset token is read only from a recovery link", () => {
  eq(resetTokenFrom("?token_hash=abc&type=recovery"), "abc");
  eq(resetTokenFrom("?token_hash=abc&type=signup"), null);
  eq(resetTokenFrom(""), null);
});

test("a new password needs 8 characters and the same text twice", () => {
  eq(PASSWORD_MIN, 8);
  eq(newPasswordProblem("", ""), "Enter a new password of at least 8 characters.");
  eq(newPasswordProblem("secret7", "secret7"), "Enter a new password of at least 8 characters."); // 7: the old 6 is no longer enough
  eq(newPasswordProblem("secret12", "secret13"), "The two passwords are not the same.");
  eq(newPasswordProblem("secret12", "secret12"), null);
});

test("sign-up and reset judge a password by the same rule", () => {
  eq(passwordProblem("secret7"), "Enter a password of at least 8 characters.");
  eq(passwordProblem("secret12"), null);
  // The sign-up screen must never send a password the reset screen would reject, or the owner meets two
  // different rules for the same account.
  for (const p of ["", "a", "secret", "secret7", "secret12", "a very long passphrase indeed"])
    eq(passwordProblem(p) === null, newPasswordProblem(p, p) === null);
});

test("an owner signing in below the minimum is nudged, not refused", () => {
  // The words matter: nothing here reads as a failure, because the sign-in succeeded.
  eq(WEAK_PASSWORD_NOTICE.includes("8 characters"), true);
  eq(/fail|error|refus|denied|cannot/i.test(WEAK_PASSWORD_NOTICE), false);
});

test("the reset request always shows the same message, account or not", () => {
  eq(RESET_SENT_TEXT, "If an account uses this email, a reset link is on its way. It works once and expires in 1 hour. Check your spam folder too.");
});
