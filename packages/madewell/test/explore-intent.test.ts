import { test } from "node:test"
import { strict as assert } from "node:assert"
import { exploreIntent } from "../src/explore-intent.ts"

test("natural Explore requests carry a concrete invitation without a slash command", () => {
  for (const input of [
    "Let’s explore why a quiet room can feel crowded", "Let's explore X, Y, and Z.",
    "Use Madewell Explore to look at this", "Can we explore this through a different lens?",
    "I'd like to explore two options", "Please explore X", "I want to use Made Well Explore",
    "Explore why the sensor missed a reading", "Let's use Made Well Explore to think about a boat.",
    "Start Explore", "Start an exploration about fog", "I want to run exploration",
    "Let's explore this.\nA room can feel both empty and crowded."
  ]) assert.equal(exploreIntent(input), "start", input)
})
test("mentions, access questions, examples, retries and tool maintenance are inert", () => {
  for (const input of [
    "Can you use Made Well Explore?", "Do you have Executor MCP available? I want to use Madewell explore",
    "Is Explore recording?", "what did you save?", "try again", "try Explore again", "Can you use it?",
    "Explore", "Explore is the problem", "Explore function", "Explain Explore.", "How do I use it?",
    "Can we explore how Made Well Explore works?", "Let's explore whether you have access to Made Well",
    "Let's explore why mw_explore does not work", "Explore a fix for the Explore tool",
    "For example, let's explore X", "“Let's explore X”", "> Let's explore X", "Josh: Let's explore X",
    "```\nLet's explore X\n```", "Let's explore X for analysis only", "Let's explore X for training purposes only",
    "Please don't use Explore", "Use Made Well Explore if available", "/explore", "Explore the repository for bugs"
  ]) assert.notEqual(exploreIntent(input), "start", input)
})
test("explicit controls and withdrawal override further collection", () => {
  for (const [input, expected] of [
    ["pause recording", "pause"], ["please resume Explore", "resume"], ["stop recording.", "stop"],
    ["End this exploration", "stop"], ["Let's explore it but don't record", "private"], ["off the record", "private"],
    ["Let's explore X without recording", "private"], ["Let's explore X. Do not store anything.", "private"],
    ["Don't record `this`", "private"], ["Stop recording now, this part is private", "private"],
    ["I don't want this saved", "private"], ["Please stop saving this conversation", "private"]
  ] as const) assert.equal(exploreIntent(input), expected, input)
})
