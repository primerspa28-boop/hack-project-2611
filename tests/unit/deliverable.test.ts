import { describe, expect, it } from "vitest";
import {
  buildFallbackDeliverable,
  combineRequestedConstraints,
  extractJsonObject,
  parseModelDeliverable,
} from "@/lib/agent/deliverable";
import type { ToolExecutionContext } from "@/lib/agent/tools";

function makeCtx(overrides?: Partial<ToolExecutionContext>): ToolExecutionContext {
  return {
    scenarioMode: "standard",
    simulatedFailureRemaining: 0,
    fetchImpl: fetch,
    cache: new Map(),
    evaluatedMetrics: [],
    plannedItems: [],
    verifiedFacts: ["Verified fact A"],
    cacheHits: 0,
    ...overrides,
  };
}

describe("deliverable helpers", () => {
  it("deduplicates combined constraints", () => {
    const combined = combineRequestedConstraints({
      goal: "Test deduplicating constraints.",
      scenarioMode: "standard",
      executionMode: "sandbox",
      constraints: ["Keep under 10MB", "Single branch"],
      customConstraint: "Keep under 10MB",
    });
    expect(combined).toEqual(["Keep under 10MB", "Single branch"]);
  });

  it("extracts JSON from fenced markdown, embedded braces, or returns null", () => {
    expect(extractJsonObject("")).toBeNull();
    expect(extractJsonObject("```json\n{\"ok\":true}\n```")).toEqual({ ok: true });
    expect(extractJsonObject("Here is the brief: {\"summary\":\"done\"} thanks.")).toEqual({
      summary: "done",
    });
    expect(extractJsonObject("Prefix {not valid json} suffix")).toBeNull();
    expect(extractJsonObject("[1, 2, 3]")).toBeNull();
  });

  it("constructs fallback deliverable with and without planned items", () => {
    const emptyRes = buildFallbackDeliverable(
      "Build agent",
      "",
      makeCtx(),
      [],
      8,
    );
    expect(emptyRes.actionItems).toHaveLength(1);
    expect(emptyRes.executiveSummary).toContain("Build agent");

    const withAdapt = buildFallbackDeliverable(
      "Build agent",
      "Custom summary",
      makeCtx({
        plannedItems: [
          {
            id: "M1",
            title: "Ship",
            priority: "P0",
            owner: "Dev",
            risk: "low",
            dependsOn: [],
            rationale: "Ready",
          },
        ],
      }),
      [
        {
          stepNumber: 2,
          trigger: "Outage",
          adjustment: "Switched tool",
          outcome: "Recovered",
        },
      ],
      8,
    );
    expect(withAdapt.adaptationLog).toHaveLength(1);
    expect(withAdapt.verificationChecklist[2]?.passed).toBe(true);
  });

  it("handles malformed or non-object model fields safely in parseModelDeliverable", () => {
    const parsedPartial = parseModelDeliverable(
      JSON.stringify({
        executiveSummary: "",
        keyDecisions: null,
        verifiedFacts: [123, "Model fact B"],
        adaptationLog: null,
        verificationChecklist: null,
      }),
      "Goal X",
      makeCtx(),
      [],
      8,
    );
    expect(parsedPartial.executiveSummary).toContain("Goal X");
    expect(parsedPartial.verifiedFacts).toContain("Model fact B");
    expect(parsedPartial.actionItems).toHaveLength(1);

    // Invalid verificationChecklist item shape triggers Zod safeParse failure -> fallback deliverable
    const invalidSchemaRes = parseModelDeliverable(
      JSON.stringify({
        executiveSummary: "Valid summary",
        verificationChecklist: [{ bad: true }],
      }),
      "Goal Y",
      makeCtx(),
      [],
      8,
    );
    expect(invalidSchemaRes.verificationChecklist).toHaveLength(3);
  });
});
