import { test } from "node:test";
import assert from "node:assert/strict";
import { captionTail, isCandidateSpeech, localCommand } from "../src/lib/voiceCommands.ts";

test("call commands are understood in everyday wording", () => {
  assert.equal(localCommand("end the interview"), "end");
  assert.equal(localCommand("Okay Nova, finish the interview please."), "end");
  assert.equal(localCommand("I want to end this call"), "end");
  assert.equal(localCommand("stop"), "stop");
  assert.equal(localCommand("mute yourself"), "mute");
  assert.equal(localCommand("unmute"), "unmute");
  assert.equal(localCommand("turn your voice back on"), "unmute");
});

test("answers and conversation commands are not treated as call commands", () => {
  assert.equal(localCommand("can you repeat the question"), null); // Nova handles this one
  assert.equal(localCommand("we stop the process when the interview of the thread ends because of a deadlock"), null);
  assert.equal(localCommand("a stop and wait protocol sends one frame"), null);
  assert.equal(localCommand("yes"), null); // only means something while confirming
});

test("yes and no only count while Nova is asking for confirmation", () => {
  assert.equal(localCommand("yes", true), "yes");
  assert.equal(localCommand("yeah", true), "yes");
  assert.equal(localCommand("no, keep going", true), null);
  assert.equal(localCommand("not yet", true), "no");
});

test("Nova's own voice from the speakers is not mistaken for the candidate", () => {
  const nova = "Okay, let's jump in. What is caching, and where can you place a cache in a web system?";
  assert.equal(isCandidateSpeech("what is caching and where can you place", nova), false);
  assert.equal(isCandidateSpeech("a cache in a web", nova), false);
  assert.equal(isCandidateSpeech("it stores frequently used data in memory", nova), true);
  assert.equal(isCandidateSpeech("sorry wait", nova), true);
  assert.equal(isCandidateSpeech("", nova), false);
  // Misheard echo with a few different words is still echo
  assert.equal(isCandidateSpeech("ok let's jump in what is cashing and where can you place the cash in a website", nova), false);
  assert.equal(isCandidateSpeech("jump in", nova), false);
});

test("captions show only the latest words", () => {
  assert.equal(captionTail("one two three", 5), "one two three");
  assert.equal(captionTail("a b c d e f g", 3), "… e f g");
});

test("an answer that reuses the question's words is not mistaken for Nova's echo", () => {
  const question = "Okay, switching gears. What does it mean for a method to be overridden in a subclass?";
  assert.ok(isCandidateSpeech("overriding means the subclass gives its own version of a method that the parent already has", question));
});
