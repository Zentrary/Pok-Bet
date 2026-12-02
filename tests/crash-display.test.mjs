// CHANGED: Crash display math is pure, so it can be checked without a browser.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function load() {
  const source = fs.readFileSync(path.join(__dirname, "../src/lib/crash-display.ts"), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports, require: () => ({}), Math, Number });
  return exports;
}

test("payout mirrors the server's floor(stake × rounded multiplier)", () => {
  const { payoutAtStep } = load();
  // (1 / 0.97) ^ 1 = 1.030927… → 4dp 1.0309 → 1000 × 1.0309 = 1030.9 → 1030
  assert.equal(payoutAtStep(1000, 3, 10), 1030);
  assert.equal(payoutAtStep(1000, 3, 0), 1000);
  assert.equal(payoutAtStep(1000, 0, 10), 1000, "zero edge means no growth");
  assert.equal(payoutAtStep(0, 3, 50), 0);
});

test("the cash-out estimate uses the two decimals the player reads", () => {
  const { cashOutEstimate } = load();
  assert.equal(cashOutEstimate(1000, 1.0309278), 1030); // label ×1.03
  assert.equal(cashOutEstimate(1000, 1.036), 1040); // label ×1.04
  assert.equal(cashOutEstimate(1000, 1.004), 1000); // label ×1.00
  assert.equal(cashOutEstimate(1000, 0.9), 1000, "never below the stake from an early frame");
  assert.equal(cashOutEstimate(-5, 2), 0);
});

test("estimate and settlement differ by at most one step (1% of the stake)", () => {
  const { cashOutEstimate, payoutAtStep } = load();
  for (const edge of [1, 2, 3, 5]) {
    for (let step = 10; step <= 400; step += 7) {
      const growth = 1 / (1 - edge / 100);
      const multiplier = Math.pow(growth, step / 10);
      const estimate = cashOutEstimate(5000, multiplier);
      const paid = payoutAtStep(5000, edge, step);
      assert.ok(
        Math.abs(estimate - paid) <= 5000 * 0.0101,
        `edge ${edge} step ${step}: estimate ${estimate} vs paid ${paid}`,
      );
    }
  }
});

test("the chart axis is linear, so the exponential climb reads as one", () => {
  const { chartY } = load();
  const ceiling = 24;
  assert.equal(chartY(0, ceiling), 57);
  assert.equal(chartY(ceiling, ceiling), 7);
  assert.equal(chartY(12, ceiling), 32, "half the ceiling sits halfway up");
  assert.equal(chartY(6, ceiling), 44.5, "linear: a quarter of the ceiling is a quarter of the rise");
  // equal value steps must produce equal pixel steps — that is what "linear" means
  const a = chartY(2, ceiling) - chartY(1, ceiling);
  const b = chartY(22, ceiling) - chartY(21, ceiling);
  assert.ok(Math.abs(a - b) < 1e-9);
  // out-of-range samples are clamped instead of shooting past the viewBox
  assert.equal(chartY(-3, ceiling), 57);
  assert.equal(chartY(999, ceiling), 7);
});

test("display values clamp, round to the visible precision and map to width", () => {
  const { displayFromMultiplier, displayedSteps, chartX } = load();
  assert.equal(displayFromMultiplier(1.5), 0.5);
  assert.equal(displayFromMultiplier(0.98), 0);
  assert.equal(displayFromMultiplier(Number.NaN), 0);
  assert.equal(displayedSteps(0.005), 0.01);
  assert.equal(displayedSteps(1.239), 1.24);
  assert.equal(displayedSteps(-2), 0);
  assert.equal(chartX(13, 0, 26), 50);
  assert.equal(chartX(0, 0, 26), 0);
});
