import { describe, expect, it, vi } from "vitest";
import { executeAgentTool, type ToolExecutionContext } from "@/lib/agent/tools";

function createTestContext(overrides?: Partial<ToolExecutionContext>): ToolExecutionContext {
  return {
    scenarioMode: "standard",
    simulatedFailureRemaining: 0,
    fetchImpl: vi.fn() as unknown as typeof fetch,
    cache: new Map(),
    evaluatedMetrics: [],
    plannedItems: [],
    verifiedFacts: [],
    cacheHits: 0,
    ...overrides,
  };
}

describe("executeAgentTool", () => {
  it("evaluates metrics safely and caches duplicate calls", async () => {
    const ctx = createTestContext();
    const first = await executeAgentTool(
      "calculate_metrics",
      { label: "Budget Cut", expression: "1000 * 0.6" },
      ctx,
    );
    expect(first.ok).toBe(true);
    expect(first.cached).toBe(false);
    expect(first.output.value).toBe(600);
    expect(ctx.evaluatedMetrics).toHaveLength(1);

    const second = await executeAgentTool(
      "calculate_metrics",
      { expression: "1000 * 0.6", label: "Budget Cut" },
      ctx,
    );
    expect(second.ok).toBe(true);
    expect(second.cached).toBe(true);
    expect(ctx.cacheHits).toBe(1);
  });

  it("blocks SSRF targets in inspect_public_url before calling fetch", async () => {
    const mockFetch = vi.fn();
    const ctx = createTestContext({
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    const result = await executeAgentTool(
      "inspect_public_url",
      { url: "https://169.254.169.254/latest/meta-data/" },
      ctx,
    );
    expect(result.ok).toBe(false);
    expect(result.output.errorCode).toBe("SSRF_BLOCKED");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("blocks unsafe redirects targeting private IPs in inspect_public_url", async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: "https://127.0.0.1/secret" },
      }),
    );
    const ctx = createTestContext({
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    const result = await executeAgentTool(
      "inspect_public_url",
      { url: "https://example.com/redirect" },
      ctx,
    );
    expect(result.ok).toBe(false);
    expect(result.output.errorCode).toBe("FETCH_ERROR");
  });

  it("extracts bounded plain text from public HTTPS HTML pages", async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce(
      new Response("<html><body><h1>Agent Docs</h1><script>evil()</script><p>Verified.</p></body></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
    );
    const ctx = createTestContext({
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    const result = await executeAgentTool(
      "inspect_public_url",
      { url: "https://example.com/docs" },
      ctx,
    );
    expect(result.ok).toBe(true);
    expect(result.output.excerpt).toBe("Agent Docs Verified.");
  });

  it("simulates transient tool failure once and succeeds on subsequent query", async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          query: {
            search: [{ title: "Cloud Run", snippet: "<b>Serverless</b> containers", pageid: 42 }],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const ctx = createTestContext({
      scenarioMode: "simulate_tool_failure",
      simulatedFailureRemaining: 1,
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    const first = await executeAgentTool(
      "search_public_knowledge",
      { query: "Cloud Run" },
      ctx,
    );
    expect(first.ok).toBe(false);
    expect(first.output.errorCode).toBe("TOOL_UNAVAILABLE");

    const retry = await executeAgentTool(
      "search_public_knowledge",
      { query: "Cloud Run" },
      ctx,
    );
    expect(retry.ok).toBe(true);
    expect(retry.output.hitCount).toBe(1);
  });

  it("validates and registers structured milestones in create_action_plan", async () => {
    const ctx = createTestContext();
    const result = await executeAgentTool(
      "create_action_plan",
      {
        objective: "Ship hardened service",
        milestones: [
          {
            id: "M1",
            title: "Add Zod guards",
            priority: "P0",
            owner: "Engineer",
            risk: "low",
            dependsOn: [],
            rationale: "Unit tests on boundary inputs",
          },
        ],
      },
      ctx,
    );
    expect(result.ok).toBe(true);
    expect(result.output.milestoneCount).toBe(1);
    expect(ctx.plannedItems).toHaveLength(1);
  });

  it("returns clean error for unknown tools", async () => {
    const ctx = createTestContext();
    const res = await executeAgentTool("nonexistent_tool", {}, ctx);
    expect(res.ok).toBe(false);
    expect(res.output.errorCode).toBe("UNKNOWN_TOOL");
  });
});
