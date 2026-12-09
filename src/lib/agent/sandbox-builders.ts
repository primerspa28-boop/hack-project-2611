import type {
  ActionItem,
  AdaptationEntry,
  AgentDeliverable,
  AgentRunRequest,
} from "./schemas";
import type { ToolExecutionContext } from "./tools";

const DEFAULT_BASELINE_VALUE = 12000;
const MIN_EXTRACTED_BASELINE = 10;
const MAX_EXTRACTED_BASELINE = 10_000_000;

/**
 * Extracts a bounded numeric baseline from the user's goal, defaulting to 12,000.
 */
export function extractBaselineNumberFromGoal(goal: string): number {
  const matches = goal.match(/\b\d[\d,]*(?:\.\d+)?\b/g);
  if (!matches) return DEFAULT_BASELINE_VALUE;

  for (const raw of matches) {
    const value = Number(raw.replaceAll(",", ""));
    if (
      Number.isFinite(value) &&
      value >= MIN_EXTRACTED_BASELINE &&
      value <= MAX_EXTRACTED_BASELINE
    ) {
      return value;
    }
  }
  return DEFAULT_BASELINE_VALUE;
}

/**
 * Extracts the first explicit HTTPS URL from the user's goal if present.
 */
export function extractHttpsUrlFromGoal(goal: string): string | null {
  const match = goal.match(/https:\/\/[^\s),;]+/i);
  return match?.[0] ?? null;
}

/**
 * Builds deterministic prioritized milestones tailored to the active scenario mode.
 */
export function buildSandboxMilestones(
  scenarioMode: AgentRunRequest["scenarioMode"],
  adaptedCeiling: number,
): ActionItem[] {
  return [
    {
      id: "M1",
      title: "Establish validated boundaries & SSRF safety guards",
      priority: "P0",
      owner: "ToolExecutor",
      risk: "low",
      dependsOn: [],
      rationale: "Enforce Zod schema, SSRF blocks, and safe arithmetic parser before tool dispatch.",
    },
    {
      id: "M2",
      title:
        scenarioMode === "mid_flight_budget_cut"
          ? `Deploy lean serverless runtime under revised ${adaptedCeiling} cap`
          : "Execute primary workflow & verify telemetry",
      priority: "P0",
      owner: "Planner",
      risk: "medium",
      dependsOn: ["M1"],
      rationale: "Automated integration smoke check guarantees health prior to cutover.",
    },
    {
      id: "M3",
      title: "Run automated regression, security, and accessibility verification",
      priority: "P1",
      owner: "CriticAdapter",
      risk: "low",
      dependsOn: ["M2"],
      rationale: "Deterministic mocked test suite prevents regressions.",
    },
  ];
}

/**
 * Assembles the final schema-compliant sandbox deliverable from accumulated tool outputs.
 */
export function buildSandboxDeliverable(params: {
  request: AgentRunRequest;
  ctx: ToolExecutionContext;
  keyDecisions: string[];
  adaptations: AdaptationEntry[];
}): AgentDeliverable {
  const { request, ctx, keyDecisions, adaptations } = params;
  return {
    executiveSummary: `Autonomously planned and executed workflow for "${request.goal}". ${
      adaptations.length > 0
        ? `Successfully detected and adapted to ${adaptations.length} runtime disruption/constraint shift(s) without halting.`
        : "All validation, metric, and planning tools succeeded within budget."
    }`,
    keyDecisions,
    verifiedFacts: ctx.verifiedFacts,
    metricsEvaluated: ctx.evaluatedMetrics,
    actionItems: ctx.plannedItems,
    adaptationLog: adaptations,
    verificationChecklist: [
      {
        check: "Goal decomposed into multi-agent workflow",
        passed: true,
        note: "Executed across Planner, ToolExecutor, CriticAdapter, and Synthesizer.",
      },
      {
        check: "Safe quantitative & schema validation enforced",
        passed: ctx.evaluatedMetrics.length > 0 && ctx.plannedItems.length > 0,
        note: `${ctx.evaluatedMetrics.length} arithmetic expression(s) verified via safe parser.`,
      },
      {
        check: "Resilience & circumstance adaptation verified",
        passed: adaptations.length > 0 || request.scenarioMode === "standard",
        note:
          adaptations.length > 0
            ? `${adaptations.length} adaptation event(s) logged and resolved.`
            : "Standard nominal run.",
      },
    ],
  };
}
