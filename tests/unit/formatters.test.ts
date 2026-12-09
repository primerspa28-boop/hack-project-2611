import { describe, expect, it } from "vitest";
import { formatRunResultAsMarkdown } from "@/lib/agent/formatters";
import { runAutonomousAgent } from "@/lib/agent/orchestrator";
import { stripHtmlToPlainText } from "@/lib/agent/security";

describe("formatRunResultAsMarkdown", () => {
  it("formats a complete agent run result with adaptations and metrics into Markdown", async () => {
    const result = await runAutonomousAgent({
      goal: "Verify markdown report export formatting for Challenge 1.",
      scenarioMode: "mid_flight_budget_cut",
      executionMode: "sandbox",
    });

    const markdown = formatRunResultAsMarkdown(result);
    expect(markdown).toContain("# AegisOps Autonomous Execution Brief");
    expect(markdown).toContain("## Runtime Adaptations");
    expect(markdown).toContain("## Quantitative Metrics");
    expect(markdown).toContain("8280");
    expect(markdown).toContain("## Action Plan");
  });
});

describe("stripHtmlToPlainText", () => {
  it("removes script/style blocks, tags, and decodes entities", () => {
    const html = `<html><head><style>body{}</style></head><body><h1>Title &amp; Go</h1><script>alert(1)</script><p>&quot;Safe&quot;</p></body></html>`;
    expect(stripHtmlToPlainText(html)).toBe('Title & Go "Safe"');
  });
});
