import { test } from "node:test";
import assert from "node:assert/strict";
import { endOfTurnMs } from "../src/lib/turnTaking.ts";

test("a thinking pause is never cut off", () => {
  assert.ok(endOfTurnMs("hmm let me think") >= 10_000);
  assert.ok(endOfTurnMs("one second") >= 10_000);
});

test("short or trailing answers get extra time", () => {
  assert.ok(endOfTurnMs("polymorphism is") > 5000); // few words
  assert.ok(endOfTurnMs("encapsulation hides the internal state of an object and") > 5000); // trails on "and"
  assert.ok(endOfTurnMs("a deadlock happens when two transactions wait for each other um") > 5000);
});

test("a complete answer and a quick command are answered promptly", () => {
  assert.equal(endOfTurnMs("inheritance lets a class reuse the fields and methods of a parent class"), 3500);
  assert.ok(endOfTurnMs("can you repeat that please") < 2500);
  assert.ok(endOfTurnMs("skip") < 2500);
  assert.ok(endOfTurnMs("I don't know") < 2500);
});
