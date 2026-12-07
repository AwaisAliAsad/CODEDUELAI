/** Turn taking: when has the candidate finished speaking? Pure, unit tested in tests/turnTaking.test.ts. */

/**
 * How long to wait in silence before treating the answer as finished.
 * A human interviewer does not jump in during a thinking pause, so the wait
 * is longer when the answer is just starting, trails off on a linking word,
 * or the candidate asked for a moment.
 */
// Chrome already waits for a short silence before it marks words as final,
// so these are added on top of that and kept short to feel like a conversation.
const WAIT_SETTLED_MS = 900; // complete sounding answer and Chrome has finalised every word
const WAIT_DONE_MS = 1600; // complete sounding answer, last words still being recognised
const WAIT_SHORT_MS = 2500; // only a few words so far: still thinking
const WAIT_TRAILING_MS = 2500; // ends on "and", "so", "um"... more is coming
const WAIT_THINKING_MS = 12000; // "let me think", "one second"
const TRAILING = /\b(and|so|but|because|or|then|like|um+|uh+|er+|hmm+|the|a|an|of|to|with|which|that|is|are|basically|actually|also|if|when|where|for|in|on)$/i;
const THINKING = /\b(let me think|give me a (second|sec|moment|minute)|one (second|sec|moment|minute)|hold on|wait|just a (second|sec|moment)|let me see|thinking)\W*$/i;

const WAIT_COMMAND_MS = 700; // "repeat that", "hint please", "skip"
const COMMAND = /^(can you |could you |please )?(repeat|say (that|it) again|pardon|hint|give me a hint|skip|next( question)?|pass|i (don'?t|do not) know|no idea)( (that|it|the question|please|this one))*\W*$/i;

export function endOfTurnMs(text: string, settled = false): number {
  const t = text.trim().toLowerCase();
  if (THINKING.test(t)) return WAIT_THINKING_MS;
  if (COMMAND.test(t)) return WAIT_COMMAND_MS;
  if (t.split(/\s+/).filter(Boolean).length < 6) return WAIT_SHORT_MS;
  if (TRAILING.test(t)) return WAIT_TRAILING_MS;
  return settled ? WAIT_SETTLED_MS : WAIT_DONE_MS;
}
