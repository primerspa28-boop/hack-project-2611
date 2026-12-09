import { describe, expect, it, vi } from "vitest";
import {
  ConfigurationError,
  MAX_AGENT_STEPS,
  runAutonomousAgent,
  type GeminiClientLike,
} from "@/lib/agent/orchestrator";

describe("runAutonomousAgent (Live Gemini mocked & Sandbox)", () => {
  it("executes multi-turn Gemini function calling with tool failure adaptation and mid-flight constraint", async () => {
    const generateContent = vi
      .fn()
      .mockResolvedValueOnce({
        functionCalls: [
          { name: "search_public_knowledge", args: { query: "Serverless Cold Starts" } },
          {
            name: "calculate_metrics",
            args: { label: "Baseline Cost", expression: "1000 * 1.2" },
          },
        ],
        candidates: [
          {
            content: {
              role: "model",
              parts: [{ text: "Calling research and calculation tools." }],
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        functionCalls: [
          {
            name: "create_action_plan",
            args: {
              objective: "Deploy lean service",
              milestones: [
                {
                  id: "M1",
                  title: "Deploy on Vercel/Cloud Run",
                  priority: "P0",
                  owner: "Solo Dev",
                  risk: "low",
                  dependsOn: [],
                  rationale: "Verify health check on public URL",
                },
              ],
            },
          },
        ],
        candidates: [
          {
            content: {
              role: "model",
              parts: [{ text: "Registering adapted milestones." }],
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        functionCalls: [],
        text: JSON.stringify({
          executiveSummary: "Recovered from upstream outage and synthesized lean deployment plan.",
          keyDecisions: ["Adopted zero-ops serverless hosting under outage constraints."],
          verifiedFacts: ["Serverless containers scale to zero."],
          adaptationLog: [],
          verificationChecklist: [
            { check: "Milestones verified", passed: true, note: "1 P0 milestone registered." },
          ],
        }),
      });

    const mockClient: GeminiClientLike = {
      models: { generateContent },
    };

    const result = await runAutonomousAgent(
      {
        goal: "Evaluate serverless hosting options and compute cost baseline.",
        scenarioMode: "simulate_tool_failure",
        executionMode: "live",
        customConstraint: "Enforce sub-10MB repository cap",
      },
      { aiClient: mockClient },
    );

    expect(result.actualExecutionMode).toBe("live");
    expect(result.status).toBe("COMPLETED_WITH_ADAPTATION");
    expect(result.toolCallsCount).toBe(3);
    expect(result.adaptationsCount).toBeGreaterThanOrEqual(2);
    expect(result.deliverable.metricsEvaluated[0]?.value).toBe(1200);
    expect(result.deliverable.actionItems).toHaveLength(1);
    expect(result.trace.some((s) => s.phase === "ADAPTATION")).toBe(true);
    expect(result.trace.some((s) => s.phase === "SYNTHESIS")).toBe(true);
  });

  it("terminates safely at MAX_AGENT_STEPS if model emits infinite tool calls", async () => {
    const generateContent = vi.fn().mockResolvedValue({
      functionCalls: [
        { name: "calculate_metrics", args: { label: "Loop Check", expression: "10 + 5" } },
      ],
      candidates: [{ content: { role: "model", parts: [{ text: "looping" }] } }],
    });

    const result = await runAutonomousAgent(
      {
        goal: "Test bounded step termination when tool loop repeats.",
        scenarioMode: "standard",
        executionMode: "live",
      },
      { aiClient: { models: { generateContent } } },
    );

    expect(generateContent).toHaveBeenCalledTimes(MAX_AGENT_STEPS);
    expect(result.status).toBe("COMPLETED_WITH_ADAPTATION");
    expect(
      result.deliverable.adaptationLog.some((a) => a.trigger.includes("MAX_AGENT_STEPS")),
    ).toBe(true);
  });

  it("throws ConfigurationError if live mode is requested without GEMINI_API_KEY", async () => {
    const originalKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      await expect(
        runAutonomousAgent({
          goal: "Check missing API key validation in live mode.",
          scenarioMode: "standard",
          executionMode: "live",
        }),
      ).rejects.toBeInstanceOf(ConfigurationError);
    } finally {
      if (originalKey !== undefined) {
        process.env.GEMINI_API_KEY = originalKey;
      }
    }
  });

  it("runs deterministic sandbox workflow for mid_flight_budget_cut", async () => {
    const result = await runAutonomousAgent({
      goal: "Design cloud rollout and adapt to mid-flight budget reduction.",
      scenarioMode: "mid_flight_budget_cut",
      executionMode: "sandbox",
    });

    expect(result.actualExecutionMode).toBe("sandbox");
    expect(result.status).toBe("COMPLETED_WITH_ADAPTATION");
    expect(result.deliverable.metricsEvaluated).toHaveLength(2);
    expect(result.deliverable.metricsEvaluated[0]?.value).toBe(13800);
    expect(result.deliverable.metricsEvaluated[1]?.value).toBe(8280);
    expect(result.deliverable.actionItems.length).toBeGreaterThanOrEqual(3);
  });

  it("runs deterministic sandbox workflow with simulated tool outage recovery", async () => {
    const result = await runAutonomousAgent({
      goal: "Investigate security controls despite primary knowledge source outage.",
      scenarioMode: "simulate_tool_failure",
      executionMode: "sandbox",
    });

    expect(result.actualExecutionMode).toBe("sandbox");
    expect(result.status).toBe("COMPLETED_WITH_ADAPTATION");
    expect(result.trace.some((step) => step.phase === "ADAPTATION")).toBe(true);
    expect(result.trace.some((step) => step.agentRole === "Planner")).toBe(true);
    expect(result.trace.some((step) => step.agentRole === "ToolExecutor")).toBe(true);
    expect(result.trace.some((step) => step.agentRole === "CriticAdapter")).toBe(true);
    expect(result.trace.some((step) => step.agentRole === "Synthesizer")).toBe(true);
  });

  it("extracts goal numeric scale dynamically and fails over cleanly in auto mode", async () => {
    const failingClient: GeminiClientLike = {
      models: {
        generateContent: vi.fn().mockRejectedValue(new Error("429 quota AIzaFakeSecret123456")),
      },
    };

    const result = await runAutonomousAgent(
      {
        goal: "Plan infrastructure scaling for 5000 requests under strict latency cap.",
        scenarioMode: "mid_flight_budget_cut",
        executionMode: "auto",
      },
      { aiClient: failingClient },
    );

    expect(result.actualExecutionMode).toBe("sandbox");
    expect(result.fallbackReason).toContain("[REDACTED_KEY]");
    expect(result.fallbackReason).not.toContain("AIzaFakeSecret");
    expect(result.deliverable.metricsEvaluated[0]?.value).toBe(5750);
    expect(result.deliverable.metricsEvaluated[1]?.value).toBe(3450);
  });

  it("falls back safely when live Gemini returns non-JSON prose", async () => {
    const proseClient: GeminiClientLike = {
      models: {
        generateContent: vi.fn().mockResolvedValue({
          functionCalls: [],
          text: "Summary: Completed autonomous architectural evaluation cleanly.",
        }),
      },
    };

    const result = await runAutonomousAgent(
      {
        goal: "Evaluate prose fallback robustness in Gemini synthesis.",
        scenarioMode: "standard",
        executionMode: "live",
      },
      { aiClient: proseClient },
    );

    expect(result.actualExecutionMode).toBe("live");
    expect(result.deliverable.executiveSummary).toContain("Completed autonomous architectural");
    expect(result.deliverable.actionItems.length).toBeGreaterThanOrEqual(1);
  });

  it("handles mid_flight_budget_cut and undefined tool args cleanly in live mode", async () => {
    const budgetClient: GeminiClientLike = {
      models: {
        generateContent: vi
          .fn()
          .mockResolvedValueOnce({
            functionCalls: [{ name: "calculate_metrics" }],
            candidates: [{ content: { role: "model", parts: [{ text: "step 1" }] } }],
          })
          .mockResolvedValueOnce({
            functionCalls: [],
            text: JSON.stringify({
              executiveSummary: "Adapted budget in live mode.",
              keyDecisions: ["Scaled down capacity."],
              verifiedFacts: [],
              adaptationLog: [],
              verificationChecklist: [{ check: "Budget updated", passed: true, note: "Done" }],
            }),
          }),
      },
    };

    const result = await runAutonomousAgent(
      {
        goal: "Re-evaluate budget under mid-flight cut in live Gemini mode.",
        scenarioMode: "mid_flight_budget_cut",
        executionMode: "live",
      },
      { aiClient: budgetClient },
    );

    expect(result.status).toBe("COMPLETED_WITH_ADAPTATION");
    expect(
      result.deliverable.adaptationLog.some((a) => a.trigger.includes("INVALID_ARGS")),
    ).toBe(true);
    expect(
      result.deliverable.adaptationLog.some((a) => a.trigger.includes("40% budget cut")),
    ).toBe(true);
  });

  it("enforces per-turn timeout and throws sanitized error in explicit live mode", async () => {
    const slowClient: GeminiClientLike = {
      models: {
        generateContent: vi.fn(
          () =>
            new Promise<never>(() => {
              // Never resolves to exercise timeout guard
            }),
        ),
      },
    };

    await expect(
      runAutonomousAgent(
        {
          goal: "Verify live mode surfaces timeout errors cleanly.",
          scenarioMode: "standard",
          executionMode: "live",
        },
        { aiClient: slowClient, turnTimeoutMs: 15 },
      ),
    ).rejects.toThrow(/timed out/i);
  });

  it("runs auto mode fallbackReason when GEMINI_API_KEY is unset and inspects goal URLs in sandbox", async () => {
    const originalKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    const mockFetch = vi.fn().mockResolvedValueOnce(
      new Response("<html><body><p>Cloud docs summary</p></body></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
    );

    try {
      const result = await runAutonomousAgent(
        {
          goal: "Inspect https://example.com/docs and adapt to custom SLA rules.",
          scenarioMode: "standard",
          executionMode: "auto",
          customConstraint: "Zero downtime cutover",
        },
        { fetchImpl: mockFetch as unknown as typeof fetch, allowNetworkInSandbox: true },
      );

      expect(result.actualExecutionMode).toBe("sandbox");
      expect(result.fallbackReason).toContain("GEMINI_API_KEY not configured");
      expect(result.deliverable.verifiedFacts.some((f) => f.includes("Cloud docs summary"))).toBe(true);
      expect(result.deliverable.adaptationLog[0]?.trigger).toContain("custom operational constraint");
    } finally {
      if (originalKey !== undefined) {
        process.env.GEMINI_API_KEY = originalKey;
      }
    }
  });
});
