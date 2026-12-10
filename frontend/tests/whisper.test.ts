import { test } from "node:test";
import assert from "node:assert/strict";
import { pickTranscript } from "../src/lib/whisper.ts";

test("Whisper's text replaces the browser's mis-heard words", () => {
  assert.equal(pickTranscript("remote prism means many forms", "Polymorphism means many forms."), "Polymorphism means many forms.");
});

test("the browser's text is kept when Whisper failed, ran away or lost the answer", () => {
  assert.equal(pickTranscript("encapsulation hides data", null), "encapsulation hides data");
  assert.equal(pickTranscript("it hides data", "Okay, switching gears. What does it mean for a method to be overridden in a subclass? It hides data and more"), "it hides data");
  assert.equal(pickTranscript("a class is a blueprint for creating objects with state", "Thank you."), "a class is a blueprint for creating objects with state");
});

test("Nova's own voice is echo; short real answers are not", async () => {
  const { isEcho } = await import("../src/lib/whisper.ts");
  const nova = "Good to meet you, Awais. I'm Nova. Okay, let's jump in. What is encapsulation and why do we use it?";
  assert.equal(isEcho("Good to meet you, Awais. I'm Nova.", nova), true);
  assert.equal(isEcho("I don't know", nova), false);
  assert.equal(isEcho("skip", nova), false);
  assert.equal(isEcho("encapsulation means hiding data inside a class behind methods", nova), false);
  assert.equal(pickTranscript("good to meet", "Good to meet you, Awais. I'm Nova.", nova), "good to meet");
});
