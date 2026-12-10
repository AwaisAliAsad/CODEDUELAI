import { test } from "node:test";
import assert from "node:assert/strict";
import { endOfTurnMs } from "../src/lib/turnTaking.ts";

test("a thinking pause is never cut off", () => {
  assert.ok(endOfTurnMs("hmm let me think") >= 10_000);
  assert.ok(endOfTurnMs("one second") >= 10_000);
});

test("a short start of an answer is not cut off", () => {
  assert.ok(endOfTurnMs("is a method to") >= 2500);
  assert.ok(endOfTurnMs("compile time polymorphism is") >= 2500);
  assert.ok(endOfTurnMs("okay let me tell you and object") >= 2500);
});

test("short or trailing answers get extra time", () => {
  const complete = endOfTurnMs("inheritance lets a class reuse the fields and methods of a parent class");
  assert.ok(endOfTurnMs("polymorphism is") > complete); // few words
  assert.ok(endOfTurnMs("encapsulation hides the internal state of an object and") > complete); // trails on "and"
  assert.ok(endOfTurnMs("a deadlock happens when two transactions wait for each other um") > complete);
});

test("a complete answer and a quick command are answered promptly", () => {
  assert.ok(endOfTurnMs("inheritance lets a class reuse the fields and methods of a parent class") <= 1800);
  assert.ok(endOfTurnMs("inheritance lets a class reuse the fields and methods of a parent class", true) <= 1200);
  assert.ok(endOfTurnMs("sorry I can't hear you") <= 700);
  assert.ok(endOfTurnMs("what was the question") <= 700);
  assert.ok(endOfTurnMs("can you repeat that please") <= 700);
  assert.ok(endOfTurnMs("skip") <= 700);
  assert.ok(endOfTurnMs("I don't know") <= 700);
});
