import assert from "node:assert/strict";
import test from "node:test";
import { evaluateKoosJr, koosJrPayloadSchema } from "./koos-jr";

test("all 29 Rasch scores and risk transitions", () => {
  const scores = [100, 92, 84.6, 79.9, 76.3, 73.3, 70.7, 68.3, 66, 63.8, 61.6, 59.4, 57.1, 54.8,
    52.5, 50, 47.5, 44.9, 42.3, 39.6, 36.9, 34.2, 31.3, 28.3, 24.9, 20.9, 15.9, 8.3, 0];
  scores.forEach((score, total) => {
    const answers = Array.from({ length: 7 }, (_, i) => Math.max(0, Math.min(4, total - 4 * i)));
    const result = evaluateKoosJr({ answers });
    assert.equal(result.rawTotal, total);
    assert.equal(result.intervalScore, score);
    assert.equal(result.delta, null);
    assert.equal(result.riskLevel, total <= 6 ? "LOW" : total <= 15 ? "MEDIUM" : "HIGH");
    assert.ok(result.summary);
  });
});

test("strict answers, milestones and signed deltas", () => {
  const answers = Array(7).fill(1);
  assert.equal(evaluateKoosJr({ answers, milestoneTag: "WEEK_6" }, 0).delta, 68.3);
  assert.equal(evaluateKoosJr({ answers }, 70.7).delta, -2.4);
  for (const payload of [{ answers, score: 100 }, { answers, milestoneTag: "OTHER" },
    ...[[], answers.slice(1), [...answers, 1], ...[-1, 5, 2.5, "2"].map(n => [n, ...answers.slice(1)])].map(answers => ({ answers }))]) {
    assert.equal(koosJrPayloadSchema.safeParse(payload).success, false);
  }
});
