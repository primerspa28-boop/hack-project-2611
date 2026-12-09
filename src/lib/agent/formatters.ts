import type { AgentRunResponse } from "./schemas";

/**
 * Formats an autonomous run response into a clean Markdown brief for export or sharing.
 */
export function formatRunResultAsMarkdown(result: AgentRunResponse): string {
  const { deliverable } = result;
  const lines: string[] = [
    `# AegisOps Autonomous Execution Brief`,
    ``,
    `- **Run ID:** \`${result.runId}\``,
    `- **Goal:** ${result.goal}`,
    `- **Scenario:** \`${result.scenarioMode}\``,
    `- **Engine:** ${result.actualExecutionMode} (\`${result.modelUsed}\`)`,
    `- **Status:** ${result.status}`,
    `- **Metrics:** ${result.trace.length} trace events · ${result.toolCallsCount} tool calls · ${result.cacheHits} cache hits · ${result.adaptationsCount} adaptation(s) · ${result.durationMs} ms`,
    ``,
    `## Executive Summary`,
    deliverable.executiveSummary,
    ``,
  ];

  if (deliverable.adaptationLog.length > 0) {
    lines.push(`## Runtime Adaptations`);
    for (const entry of deliverable.adaptationLog) {
      lines.push(`- **Step ${entry.stepNumber} · Trigger:** ${entry.trigger}`);
      lines.push(`  - *Adjustment:* ${entry.adjustment}`);
      lines.push(`  - *Outcome:* ${entry.outcome}`);
    }
    lines.push(``);
  }

  if (deliverable.metricsEvaluated.length > 0) {
    lines.push(`## Quantitative Metrics`);
    for (const metric of deliverable.metricsEvaluated) {
      lines.push(`- **${metric.label}:** \`${metric.expression}\` = **${metric.value}**`);
    }
    lines.push(``);
  }

  if (deliverable.keyDecisions.length > 0) {
    lines.push(`## Key Autonomous Decisions`);
    for (const decision of deliverable.keyDecisions) {
      lines.push(`- ${decision}`);
    }
    lines.push(``);
  }

  lines.push(`## Action Plan`);
  for (const item of deliverable.actionItems) {
    const dep = item.dependsOn.length > 0 ? ` (depends on ${item.dependsOn.join(", ")})` : "";
    lines.push(
      `- **[${item.priority}] ${item.id}: ${item.title}**${dep} — Owner: ${item.owner}, Risk: ${item.risk}. *Rationale:* ${item.rationale}`,
    );
  }
  lines.push(``);

  if (deliverable.verificationChecklist.length > 0) {
    lines.push(`## Verification Checklist`);
    for (const check of deliverable.verificationChecklist) {
      lines.push(`- [${check.passed ? "x" : " "}] **${check.check}:** ${check.note}`);
    }
  }

  return lines.join("\n");
}
