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
            search: [
              { title: "Cloud Run", snippet: "<b>Serverless</b> containers", pageid: 42 },
              { title: "Fallback Entry", snippet: "No pageid present" },
            ],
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
    expect(retry.output.hitCount).toBe(2);

    const cachedSearch = await executeAgentTool(
      "search_public_knowledge",
      { query: "Cloud Run" },
      ctx,
    );
    expect(cachedSearch.ok).toBe(true);
    expect(cachedSearch.cached).toBe(true);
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

  it("rejects invalid tool arguments and dangerous arithmetic safely", async () => {
    const ctx = createTestContext();

    const badSearch = await executeAgentTool("search_public_knowledge", { query: "a" }, ctx);
    expect(badSearch.ok).toBe(false);
    expect(badSearch.output.errorCode).toBe("INVALID_ARGS");

    const badMath = await executeAgentTool(
      "calculate_metrics",
      { label: "Bad Expr", expression: "process.exit(1)" },
      ctx,
    );
    expect(badMath.ok).toBe(false);
    expect(badMath.output.errorCode).toBe("MATH_VALIDATION_ERROR");

    const invalidMathArgs = await executeAgentTool(
      "calculate_metrics",
      { label: "", expression: "1+1" },
      ctx,
    );
    expect(invalidMathArgs.ok).toBe(false);
    expect(invalidMathArgs.output.errorCode).toBe("INVALID_ARGS");

    const invalidUrlArgs = await executeAgentTool(
      "inspect_public_url",
      { url: "bad" },
      ctx,
    );
    expect(invalidUrlArgs.ok).toBe(false);
    expect(invalidUrlArgs.output.errorCode).toBe("INVALID_ARGS");

    const badPlan = await executeAgentTool(
      "create_action_plan",
      { objective: "Too short", milestones: [] },
      ctx,
    );
    expect(badPlan.ok).toBe(false);
    expect(badPlan.output.errorCode).toBe("INVALID_ARGS");
  });

  it("handles upstream HTTP errors, redirect caps, network errors, caching, and 32KB streaming", async () => {
    const encoder = new TextEncoder();
    const oversizedStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("X".repeat(20_000)));
        controller.enqueue(encoder.encode("Y".repeat(20_000)));
        controller.close();
      },
    });

    const httpErrFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("Service Down", { status: 502 }))
      .mockRejectedValueOnce(new Error("DNS lookup failed"))
      .mockResolvedValueOnce(new Response("Missing page", { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 302 }))
      .mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: "https://example.com/hop1" } }),
      )
      .mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: "https://example.com/hop2" } }),
      )
      .mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: "https://example.com/hop3" } }),
      )
      .mockResolvedValueOnce(
        new Response(oversizedStream, {
          status: 200,
          headers: { "content-type": "text/plain" },
        }),
      );

    const ctx = createTestContext({ fetchImpl: httpErrFetch as unknown as typeof fetch });

    const searchFail = await executeAgentTool("search_public_knowledge", { query: "Next.js" }, ctx);
    expect(searchFail.ok).toBe(false);
    expect(searchFail.output.errorCode).toBe("UPSTREAM_HTTP_ERROR");

    const searchNetErr = await executeAgentTool("search_public_knowledge", { query: "React" }, ctx);
    expect(searchNetErr.ok).toBe(false);
    expect(searchNetErr.output.errorCode).toBe("NETWORK_ERROR");

    const url404 = await executeAgentTool(
      "inspect_public_url",
      { url: "https://example.com/404" },
      ctx,
    );
    expect(url404.ok).toBe(false);
    expect(url404.output.errorCode).toBe("UPSTREAM_HTTP_ERROR");

    const missingLoc = await executeAgentTool(
      "inspect_public_url",
      { url: "https://example.com/bad-redir" },
      ctx,
    );
    expect(missingLoc.ok).toBe(false);
    expect(missingLoc.output.errorCode).toBe("INVALID_REDIRECT");

    const tooManyRedirects = await executeAgentTool(
      "inspect_public_url",
      { url: "https://example.com/start" },
      ctx,
    );
    expect(tooManyRedirects.ok).toBe(false);
    expect(tooManyRedirects.output.errorCode).toBe("TOO_MANY_REDIRECTS");

    const boundedRes = await executeAgentTool(
      "inspect_public_url",
      { url: "https://example.com/stream" },
      ctx,
    );
    expect(boundedRes.ok).toBe(true);
    expect(String(boundedRes.output.excerpt).length).toBeLessThanOrEqual(2200);

    // Null-body fallback path + cache hit
    const nullBodyFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: null,
      headers: new Headers({ "content-type": "text/plain" }),
      text: async () => "Null body fallback text",
    } as unknown as Response);
    const nullBodyCtx = createTestContext({ fetchImpl: nullBodyFetch as unknown as typeof fetch });
    const nullRes = await executeAgentTool(
      "inspect_public_url",
      { url: "https://example.com/nullbody" },
      nullBodyCtx,
    );
    expect(nullRes.ok).toBe(true);
    expect(nullRes.output.excerpt).toBe("Null body fallback text");

    // Valid safe single-hop redirect to public HTTPS target
    const validRedirFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: "https://example.com/final" } }),
      )
      .mockResolvedValueOnce(
        new Response("Redirect target content", {
          status: 200,
          headers: { "content-type": "text/plain" },
        }),
      );
    const validRedirCtx = createTestContext({
      fetchImpl: validRedirFetch as unknown as typeof fetch,
    });
    const redirRes = await executeAgentTool(
      "inspect_public_url",
      { url: "https://example.com/go" },
      validRedirCtx,
    );
    expect(redirRes.ok).toBe(true);
    expect(redirRes.output.finalUrl).toBe("https://example.com/final");
  });
});
