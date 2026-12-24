import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { z } from "zod";
import { extractGatewayCostUsd, llmObject, llmText } from "./index";

describe("llm timeout validation", () => {
  it("rejects non-positive or non-finite timeoutMs before calling a provider", async () => {
    for (const bad of [0, -100, Number.NaN, Number.POSITIVE_INFINITY]) {
      await assert.rejects(
        () => llmText("guard", { prompt: "test", timeoutMs: bad }),
        /Invalid timeoutMs/,
      );
      await assert.rejects(
        () => llmObject("guard", { prompt: "test", schema: z.object({ ok: z.boolean() }), timeoutMs: bad }),
        /Invalid timeoutMs/,
      );
    }
  });
});

describe("extractGatewayCostUsd", () => {
  it("extracts numeric or numeric-string Gateway cost and returns null otherwise", () => {
    assert.equal(extractGatewayCostUsd({ gateway: { cost: 0.0042 } }), 0.0042);
    assert.equal(extractGatewayCostUsd({ gateway: { cost: "0.015" } }), 0.015);
    assert.equal(extractGatewayCostUsd({ gateway: { cost: 0 } }), 0);
    assert.equal(extractGatewayCostUsd({}), null);
    assert.equal(extractGatewayCostUsd(undefined), null);
    assert.equal(extractGatewayCostUsd({ gateway: { cost: null } }), null);
    assert.equal(extractGatewayCostUsd({ gateway: { cost: "" } }), null);
    assert.equal(extractGatewayCostUsd({ gateway: { cost: -0.5 } }), null);
    assert.equal(extractGatewayCostUsd({ gateway: { cost: "not-a-number" } }), null);
  });
});
