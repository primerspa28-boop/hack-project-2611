import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as orchestrator from "@/lib/agent/orchestrator";
import { GET as getHealth } from "@/app/api/health/route";
import { POST as runAgent } from "@/app/api/agent/run/route";
import { resetRateLimiter } from "@/lib/agent/security";

describe("API integration tests (/api/health and /api/agent/run)", () => {
  beforeEach(() => {
    resetRateLimiter();
  });

  it("GET /api/health returns 200 status and readiness boolean without leaking secrets", async () => {
    const originalKey = process.env.GEMINI_API_KEY;
    const originalModel = process.env.GEMINI_MODEL;
    try {
      delete process.env.GEMINI_API_KEY;
      delete process.env.GEMINI_MODEL;
      const unconfiguredRes = await getHealth();
      expect(unconfiguredRes.status).toBe(200);
      const bodyA = (await unconfiguredRes.json()) as Record<string, unknown>;
      expect(bodyA.status).toBe("ok");
      expect(bodyA.geminiConfigured).toBe(false);
      expect(bodyA.model).toBe("gemini-2.5-flash");
      expect(bodyA).not.toHaveProperty("apiKey");
      expect(bodyA).not.toHaveProperty("GEMINI_API_KEY");

      process.env.GEMINI_API_KEY = "AIzaTestDummyKeyForHealthRoute";
      process.env.GEMINI_MODEL = "gemini-2.5-pro";
      const configuredRes = await getHealth();
      const bodyB = (await configuredRes.json()) as Record<string, unknown>;
      expect(bodyB.geminiConfigured).toBe(true);
      expect(bodyB.model).toBe("gemini-2.5-pro");
      expect(JSON.stringify(bodyB)).not.toContain("AIzaTestDummyKey");
    } finally {
      if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = originalKey;
      if (originalModel === undefined) delete process.env.GEMINI_MODEL;
      else process.env.GEMINI_MODEL = originalModel;
    }
  });

  it("POST /api/agent/run executes sandbox workflow and returns 200", async () => {
    const req = new NextRequest("http://localhost:3000/api/agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.10" },
      body: JSON.stringify({
        goal: "Analyze cloud architecture trade-offs and produce an implementation plan.",
        scenarioMode: "mid_flight_budget_cut",
        executionMode: "sandbox",
      }),
    });

    const response = await runAgent(req);
    expect(response.status).toBe(200);
    const data = (await response.json()) as {
      status: string;
      adaptationsCount: number;
      deliverable: { actionItems: unknown[] };
    };
    expect(data.status).toBe("COMPLETED_WITH_ADAPTATION");
    expect(data.adaptationsCount).toBe(1);
    expect(data.deliverable.actionItems.length).toBeGreaterThanOrEqual(1);
  });

  it("POST /api/agent/run returns 400 for malformed JSON and invalid goal", async () => {
    const badJsonReq = new NextRequest("http://localhost:3000/api/agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.11" },
      body: "{bad json",
    });
    expect((await runAgent(badJsonReq)).status).toBe(400);

    const shortGoalReq = new NextRequest("http://localhost:3000/api/agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.12" },
      body: JSON.stringify({ goal: "short" }),
    });
    expect((await runAgent(shortGoalReq)).status).toBe(400);

    const oversizedReq = new NextRequest("http://localhost:3000/api/agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.13" },
      body: JSON.stringify({ goal: "A".repeat(17_000) }),
    });
    expect((await runAgent(oversizedReq)).status).toBe(413);

    const declaredOversizedReq = new NextRequest("http://localhost:3000/api/agent/run", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": "20000",
        "x-forwarded-for": "203.0.113.13",
      },
      body: JSON.stringify({ goal: "Valid length goal" }),
    });
    expect((await runAgent(declaredOversizedReq)).status).toBe(413);
  });

  it("POST /api/agent/run returns 400 when live execution is requested without GEMINI_API_KEY", async () => {
    const original = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const req = new NextRequest("http://localhost:3000/api/agent/run", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.14" },
        body: JSON.stringify({
          goal: "Verify live execution rejects missing API key cleanly.",
          executionMode: "live",
        }),
      });
      const res = await runAgent(req);
      expect(res.status).toBe(400);
    } finally {
      if (original !== undefined) process.env.GEMINI_API_KEY = original;
    }
  });

  it("POST /api/agent/run returns 400 on unreadable body and 500 on unexpected orchestrator error", async () => {
    const unreadableReq = {
      headers: new Headers({ "x-real-ip": "203.0.113.15" }),
      text: async () => {
        throw new Error("Stream aborted");
      },
    } as unknown as NextRequest;

    const unreadableRes = await runAgent(unreadableReq);
    expect(unreadableRes.status).toBe(400);

    const spy = vi
      .spyOn(orchestrator, "runAutonomousAgent")
      .mockRejectedValueOnce(new Error("Unexpected crash AIzaSecret123456"));

    try {
      const req = new NextRequest("http://localhost:3000/api/agent/run", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-real-ip": "203.0.113.16" },
        body: JSON.stringify({
          goal: "Trigger unexpected server failure to verify error sanitization.",
          executionMode: "sandbox",
        }),
      });
      const res = await runAgent(req);
      expect(res.status).toBe(500);
      const body = (await res.json()) as { error: string };
      expect(body.error).toContain("[REDACTED_KEY]");
      expect(body.error).not.toContain("AIzaSecret");
    } finally {
      spy.mockRestore();
    }
  });

  it("POST /api/agent/run enforces sliding-window rate limits with HTTP 429", async () => {
    for (let i = 0; i < 15; i += 1) {
      const req = new NextRequest("http://localhost:3000/api/agent/run", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.99" },
        body: JSON.stringify({
          goal: "Quick valid rate limit integration test objective.",
          executionMode: "sandbox",
        }),
      });
      const res = await runAgent(req);
      expect(res.status).toBe(200);
    }

    const throttledReq = new NextRequest("http://localhost:3000/api/agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.99" },
      body: JSON.stringify({
        goal: "Request expected to trigger rate limiter.",
        executionMode: "sandbox",
      }),
    });
    const throttledRes = await runAgent(throttledReq);
    expect(throttledRes.status).toBe(429);
    expect(throttledRes.headers.get("Retry-After")).toBeTruthy();
  });

  it("POST /api/agent/run rejects non-JSON Content-Type with 415 and falls back to local-client", async () => {
    const badTypeReq = new NextRequest("http://localhost:3000/api/agent/run", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "plain text",
    });
    const badTypeRes = await runAgent(badTypeReq);
    expect(badTypeRes.status).toBe(415);

    const noIpReq = new NextRequest("http://localhost:3000/api/agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        goal: "Verify default local-client identifier when IP headers are absent.",
        executionMode: "sandbox",
      }),
    });
    const noIpRes = await runAgent(noIpReq);
    expect(noIpRes.status).toBe(200);
  });
});
