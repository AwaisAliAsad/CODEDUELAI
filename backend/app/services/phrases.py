"""
Nova's conversational lines.

Every kind of line has many natural variants, and `pick` never reuses a variant
within one interview until all of them have been used (then it takes the one
used longest ago). The technical content (questions, follow ups, notes) still
comes word for word from the RAG knowledge base; only the glue around it varies.
"""

import random
from typing import Dict, List, Sequence, Tuple

ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"]

POOLS: Dict[str, Sequence[str]] = {
    "greeting": [
        "Hi {name}, I'm {nova}, a {role} here at CodeDuel. Nice to meet you.",
        "Hello {name}, good to see you. I'm {nova}, I work as a {role} at CodeDuel.",
        "Hey {name}, thanks for making the time. I'm {nova}, a {role} on the team here.",
        "Hi {name}, welcome. My name is {nova} and I'm a {role} at CodeDuel.",
        "Good to meet you, {name}. I'm {nova}, one of the {role}s here at CodeDuel.",
    ],
    "intro": [
        "We'll go through {count} {topic} {qword} today, at {level} level. Think out loud, there's no rush, and if anything is unclear just ask me to repeat it or for a hint.",
        "The plan is simple: {count} {topic} {qword}, {level} level. I care more about how you think than about perfect wording, so talk me through it. You can ask for a hint any time.",
        "I've got {count} {topic} {qword} for you, pitched at {level} level. Take your time with each one, and feel free to ask me to repeat something or give you a nudge.",
    ],
    "intro_one": [
        "We'll go through one {topic} question today, at {level} level. Think out loud, there's no rush, and if anything is unclear just ask me to repeat it or for a hint.",
        "The plan is simple: one {topic} question, {level} level. I care more about how you think than about perfect wording, so talk me through it. You can ask for a hint any time.",
        "I've got one {topic} question for you, pitched at {level} level. Take your time, and feel free to ask me to repeat it or give you a nudge.",
    ],
    "ask_intro": [
        "Before we start, tell me a little about yourself. What's your name, what are you studying, and what kind of role are you aiming for?",
        "Before we dive in, I'd love to know you a bit. Could you introduce yourself: your name, your studies, and what you'd like to do next?",
        "To begin, why don't you tell me about yourself? Your name, where you're studying, and what you're working towards.",
    ],
    "intro_thanks": [
        "Nice to meet you, {name}. Thanks for sharing that.",
        "Great, thanks {name}. It's good to know a bit about you.",
        "Lovely to meet you, {name}. Thanks for the introduction.",
    ],
    "first_lead": [
        "Let's start.",
        "Okay, let's jump in.",
        "Alright, first question.",
        "Let's begin with this one.",
    ],
    "next_lead": [
        "Next one.",
        "Here's the {ordinal} question.",
        "Okay, question {number}.",
        "Let's try a different angle.",
        "This one is about something a bit different.",
        "On to question {number}.",
        "Here's the next one for you.",
    ],
    "last_lead": [
        "Last one.",
        "Okay, final question.",
        "This is the last question.",
        "Let's finish with this one.",
    ],
    "transition": [
        "Let's move on.",
        "Okay, let's keep going.",
        "Alright.",
        "Good, let's continue.",
        "Okay.",
        "Right, moving on.",
        "Let's keep the momentum going.",
    ],
    "praise": [
        "That's a solid answer.",
        "Nice, that's what I was looking for.",
        "Good explanation.",
        "Great, that covers it well.",
        "Yes, exactly.",
        "That's a really clear way to put it.",
        "Good, you clearly know this one.",
        "Nicely done, {name}.",
        "I like that answer.",
        "That's spot on.",
    ],
    "praise_detail": [
        "I liked that you brought this in: {concepts}.",
        "Good that you covered {concepts}.",
        "Mentioning {concepts} was a good touch.",
        "You hit the important points, {concepts}.",
    ],
    "partial": [
        "Okay, you're on the right track.",
        "Good start.",
        "Alright, that's partly there.",
        "Okay, I see where you're going.",
        "That's a fair start.",
        "Mm, some good points in there.",
        "Okay, you've got part of it.",
        "Right, that's heading in the right direction.",
    ],
    "weak": [
        "Hmm, okay.",
        "Okay, I think there's more to it.",
        "Alright, let's dig into that a little.",
        "I see. Let me push on that a bit.",
        "Okay, thanks. Let's unpack it together.",
        "Mm, not quite all of it yet.",
        "Okay. I think a few key ideas are missing.",
    ],
    "weak_bridge": [
        "One thing I'd like to hear more about: {concept}.",
        "There's one piece missing, and it matters here: {concept}.",
        "What I didn't hear much about was this: {concept}.",
        "Let's go a bit deeper on one part: {concept}.",
        "One important piece didn't come up yet: {concept}.",
        "I want to push on one area, {concept}.",
        "There's a key idea we haven't covered yet: {concept}.",
        "Let me ask about one part you skipped over: {concept}.",
    ],
    "weak_move_on": [
        "Okay, thanks for giving it a go.",
        "Alright, thanks for talking me through that.",
        "Okay, fair enough.",
        "Thanks, that's useful to hear.",
        "Okay, I appreciate you trying that one.",
    ],
    "apology": [
        "Sorry, you're right, I already asked that.",
        "My mistake, that was the same question again.",
        "Fair point, I repeated myself there. Sorry about that.",
    ],
    "skip_comfort": [
        "No problem, that one is tricky.",
        "That's okay, it's a tough one.",
        "Sure, no worries.",
        "That's fine, let's not get stuck on it.",
        "Fair enough, it happens.",
        "No stress, we can move on.",
        "Totally fine.",
    ],
    "teach": [
        "Quick pointer for later: {note}",
        "Just so you know for next time: {note}",
        "Something worth reading up on: {note}",
        "For reference: {note}",
        "The short version is: {note}",
    ],
    "hint": [
        "Here's a hint: think about {concept}. How does it connect to the question?",
        "A small nudge. Think about {concept}, where does that fit in?",
        "Here's a clue: {concept}.",
        "Think about this for a second: {concept}. Does that help?",
        "One word to start from: {concept}.",
        "Try starting from {concept} and build from there.",
    ],
    "repeat": [
        "Sure, here it is again.",
        "Of course.",
        "No problem, once more.",
        "Sure thing.",
        "Yes, let me say that again.",
    ],
    "verify": [
        "You covered {concept} well. So I can understand your reasoning, one quick question on it.",
        "Nice. One quick thing on {concept}.",
        "Good. I'd like to hear a little more on one point, {concept}.",
        "That was clear. A short follow up on {concept}.",
        "Okay, one quick question on {concept} before we move on.",
    ],
    "verify_ack": [
        "Thanks, that helps me understand your reasoning.",
        "Got it, thanks.",
        "Okay, that makes sense.",
        "Thanks for explaining that.",
        "Alright, good to know.",
    ],
    "wait": [
        "Sure, take your time.",
        "Of course, no rush.",
        "Take a moment, I'm here.",
        "No problem, think it through.",
    ],
    "welcome_back": [
        "Welcome back {name}. We were on question {number}.",
        "Hi again {name}, let's pick up where we left off, question {number}.",
        "Good to have you back, {name}. Back to question {number}.",
    ],
    "closing": [
        "That was the last question. Thank you so much for your time today, {name}, it was really nice talking with you.",
        "And that's the end of the interview, {name}. Thanks for walking me through your thinking, I enjoyed it.",
        "That wraps it up, {name}. Thanks for talking with me today, you handled it well.",
        "That's everything from me, {name}. Thank you for your time, it was a pleasure.",
    ],
    "goodbye": [
        "Best of luck with your preparation. Take care, goodbye!",
        "Keep practising and you'll do great. All the best, goodbye!",
        "Good luck with your interviews ahead. Take care!",
    ],
    "closing_tail": [
        "Click End interview whenever you're ready and I'll prepare your report.",
        "When you're ready, click End interview and your report will be waiting.",
        "Hit End interview and I'll put your report together.",
    ],
}


def used_tags(transcript: List[Dict]) -> List[str]:
    """Variants already spoken in this interview, oldest first."""
    return [t for m in (transcript or []) for t in m.get("t", [])]


def pick(key: str, used: List[str], **fmt) -> Tuple[str, str]:
    """A variant of `key` not used yet in this interview, else the one used longest ago."""
    pool = POOLS[key]
    tags = [f"{key}:{i}" for i in range(len(pool))]
    fresh = [i for i, t in enumerate(tags) if t not in used]
    if fresh:
        i = random.choice(fresh)
    else:
        last_use = {t: idx for idx, t in enumerate(used) if t.startswith(f"{key}:")}
        i = min(range(len(pool)), key=lambda j: last_use.get(tags[j], -1))
    return pool[i].format(**fmt), tags[i]


def ordinal(n: int) -> str:
    return ORDINALS[n - 1] if 0 < n <= len(ORDINALS) else f"number {n}"
