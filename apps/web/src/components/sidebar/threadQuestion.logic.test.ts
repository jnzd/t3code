import { describe, expect, it } from "vite-plus/test";

import { findReplyQuestion } from "./threadQuestion.logic";

describe("findReplyQuestion", () => {
  it.each([
    ["Done.\n\nWant me to push it?", "Want me to push it?"],
    ["It is on version 2. **Should I update `app.ts` first?**", "Should I update app.ts first?"],
    ["Two ways:\n\n1. Keep it\n2. Drop it\n\nWhich do you prefer?", "Which do you prefer?"],
    ["Should I merge?\n\nShould I also tag it?", "Should I also tag it?"],
    ["Both work. Let me know which one to ship.", "Let me know which one to ship."],
    ["Shall I run it?\n\n```sh\ncurl 'x?y'\n```", "Shall I run it?"],
  ])("finds the question in %j", (reply, question) => {
    expect(findReplyQuestion(reply)).toBe(question);
  });

  it.each([
    "All tests pass and the branch is pushed.",
    "Why did it fail? The cache was stale.\n\nI cleared it.\n\nTests pass.\n\nThe branch is up.\n\nDone.",
    "Run this:\n\n```sh\ntest -f a && echo ok?\n```",
    "Fixed. Anything else?",
    "Let me know if you hit it again.",
  ])("finds none in %j", (reply) => {
    expect(findReplyQuestion(reply)).toBeNull();
  });
});
