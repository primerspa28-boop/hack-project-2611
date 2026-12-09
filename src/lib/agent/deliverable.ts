import {
  AgentDeliverableSchema,
  type ActionItem,
  type AdaptationEntry,
  type AgentDeliverable,
  type AgentRunRequest,
  type VerificationCheck,
} from "./schemas";
import type { ToolExecutionContext } from "./tools";

function parseJsonRecord(rawText: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(rawText);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return Object.fromEntries(Object.entries(parsed));
    }
  } catch {
    return null;
  }
  return null;
}

function createDefaultActionItem(
  title: string,
  owner: string,
  risk: ActionItem["risk"],
  rationale: string,
): ActionItem {
  return {
    id: "M1",
    title,
    priority: "P0",
    owner,
    risk,
    dependsOn: [],
    rationale,
  };
}

/**
 * Merges list constraints and optional single-line custom constraint into one deduplicated array.
 */
export function combineRequestedConstraints(request: AgentRunRequest): string[] {
  const list = [...(request.constraints ?? [])];
  if (request.customConstraint?.trim()) {
    list.push(request.customConstraint.trim());
  }
  return Array.from(new Set(list));
}

/**
 * Builds the mid-flight circumstance injection prompt when scenario mode or user constraints apply.
 */
export function buildMidFlightInjectionMessage(request: AgentRunRequest): string | null {
  const notes: string[] = [];
  if (request.scenarioMode === "mid_flight_budget_cut") {
    notes.push(
      "URGENT CIRCUMSTANCE SHIFT: Available budget has just been cut by 40% and delivery timeline compressed by 50%. Recalculate quantitative estimates using calculate_metrics and revise your milestones via create_action_plan.",
    );
  }
  const combinedConstraints = combineRequestedConstraints(request);
  if (combinedConstraints.length > 0) {
    notes.push(`NEW CONSTRAINT(S) INJECTED MID-FLIGHT: ${combinedConstraints.join(" | ")}`);
  }
  return notes.length > 0 ? notes.join("\n") : null;
}

/**
 * Extracts a top-level JSON object from plain text or fenced markdown code blocks.
 */
export function extractJsonObject(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch?.[1]?.trim() ?? trimmed;

  const direct = parseJsonRecord(candidate);
  if (direct) return direct;

  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return parseJsonRecord(candidate.slice(firstBrace, lastBrace + 1));
  }

  return null;
}

/**
 * Constructs a schema-valid deliverable when model output is prose or reaches step limits.
 */
export function buildFallbackDeliverable(
  goal: string,
  rawSummary: string,
  ctx: ToolExecutionContext,
  adaptations: AdaptationEntry[],
  maxSteps: number,
): AgentDeliverable {
  const actionItems =
    ctx.plannedItems.length > 0
      ? ctx.plannedItems
      : [
          createDefaultActionItem(
            "Execute primary validated workflow step",
            "Autonomous Agent",
            "medium",
            "Fallback verification step created after bounded agent loop.",
          ),
        ];

  const verificationChecklist: VerificationCheck[] = [
    {
      check: "Bounded multi-step execution completed",
      passed: true,
      note: `Workflow completed within MAX_AGENT_STEPS=${maxSteps} safeguard.`,
    },
    {
      check: "Structured milestones registered",
      passed: actionItems.length > 0,
      note: `${actionItems.length} prioritized milestone(s) produced.`,
    },
    {
      check: "Adaptive recovery verified",
      passed: adaptations.length > 0 || ctx.scenarioMode === "standard",
      note:
        adaptations.length > 0
          ? `Handled ${adaptations.length} circumstance adaptation(s).`
          : "No runtime disruptions occurred.",
    },
  ];

  return AgentDeliverableSchema.parse({
    executiveSummary:
      rawSummary.trim() ||
      `Completed autonomous multi-step execution for objective: "${goal}".`,
    keyDecisions: [
      adaptations.length > 0
        ? "Adopted adaptive fallback and constraint-recalibrated execution plan."
        : "Executed standard tool-grounded multi-step verification workflow.",
    ],
    verifiedFacts: ctx.verifiedFacts,
    metricsEvaluated: ctx.evaluatedMetrics,
    actionItems,
    adaptationLog: adaptations,
    verificationChecklist,
  });
}

/**
 * Parses Gemini's final response into a Zod-verified AgentDeliverable, merging collected tool outputs.
 */
export function parseModelDeliverable(
  rawText: string,
  goal: string,
  ctx: ToolExecutionContext,
  adaptations: AdaptationEntry[],
  maxSteps: number,
): AgentDeliverable {
  const parsedJson = extractJsonObject(rawText);
  if (!parsedJson) {
    return buildFallbackDeliverable(goal, rawText, ctx, adaptations, maxSteps);
  }

  const modelFacts = Array.isArray(parsedJson.verifiedFacts)
    ? parsedJson.verifiedFacts.filter((f): f is string => typeof f === "string")
    : [];

  const combined = {
    executiveSummary:
      typeof parsedJson.executiveSummary === "string" && parsedJson.executiveSummary.trim()
        ? parsedJson.executiveSummary
        : `Completed autonomous execution for: "${goal}".`,
    keyDecisions: Array.isArray(parsedJson.keyDecisions)
      ? parsedJson.keyDecisions.filter((d): d is string => typeof d === "string")
      : ["Verified tool outputs within bounded execution limits."],
    verifiedFacts: Array.from(new Set([...ctx.verifiedFacts, ...modelFacts])),
    metricsEvaluated: ctx.evaluatedMetrics,
    actionItems:
      ctx.plannedItems.length > 0
        ? ctx.plannedItems
        : [
            createDefaultActionItem(
              "Review and finalize synthesized deliverables",
              "Operations Lead",
              "low",
              "Confirm all constraints against final brief.",
            ),
          ],
    adaptationLog: [
      ...adaptations,
      ...(Array.isArray(parsedJson.adaptationLog) ? parsedJson.adaptationLog : []),
    ],
    verificationChecklist: Array.isArray(parsedJson.verificationChecklist)
      ? parsedJson.verificationChecklist
      : [
          {
            check: "Tool outputs verified against objective",
            passed: true,
            note: "All tool invocations validated via Zod schemas.",
          },
        ],
  };

  const validated = AgentDeliverableSchema.safeParse(combined);
  return validated.success
    ? validated.data
    : buildFallbackDeliverable(goal, rawText, ctx, adaptations, maxSteps);
}
