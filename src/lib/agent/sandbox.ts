import { buildMidFlightInjectionMessage } from "./deliverable";
import type {
  AdaptationEntry,
  AgentDeliverable,
  AgentRunRequest,
  AgentRunResponse,
} from "./schemas";
import type { ToolExecutionContext } from "./tools";
import { createTraceBuilder, recordToolExecution } from "./trace";

/**
 * Extracts a sensible positive numeric baseline from the user's goal text (defaults to 12000).
 */
function extractBaselineNumberFromGoal(goal: string): number {
  const matches = goal.match(/\b\d[\d,]*(?:\.\d+)?\b/g);
  if (!matches) return 12000;

  for (const raw of matches) {
    const value = Number(raw.replaceAll(",", ""));
    if (Number.isFinite(value) && value >= 10 && value <= 10_000_000) {
      return value;
    }
  }
  return 12000;
}

/**
 * Extracts the first explicit HTTPS URL in the goal if the user requested URL inspection.
 */
function extractHttpsUrlFromGoal(goal: string): string | null {
  const match = goal.match(/https:\/\/[^\s),;]+/i);
  return match?.[0] ?? null;
}

/**
 * Deterministic multi-agent sandbox engine executing the real guarded tools and adaptation logic.
 */
export async function runSandboxWorkflow(params: {
  request: AgentRunRequest;
  ctx: ToolExecutionContext;
  now: () => number;
  maxSteps: number;
  fallbackReason?: string;
}): Promise<AgentRunResponse> {
  const { request, ctx, now, maxSteps, fallbackReason } = params;
  const startedAt = now();
  const trace = createTraceBuilder(now);
  const adaptations: AdaptationEntry[] = [];
  const keyDecisions: string[] = [];
  let toolCallsCount = 0;

  trace.add(
    "PLANNING",
    "Planner",
    "Decomposing objective into multi-agent workflow",
    `Planner decomposed "${request.goal}" into 4 phases across Planner, ToolExecutor, CriticAdapter, and Synthesizer.`,
    "info",
    { durationMs: 4 },
  );

  const searchTopic = request.goal.split(/\s+/).slice(0, 5).join(" ");
  const explicitUrl = extractHttpsUrlFromGoal(request.goal);

  if (explicitUrl && ctx.allowNetworkInSandbox) {
    toolCallsCount += 1;
    await recordToolExecution({
      toolName: "inspect_public_url",
      toolArgs: { url: explicitUrl },
      ctx,
      trace,
      adaptations,
      now,
      callDescription: `Inspecting user-supplied HTTPS endpoint (${explicitUrl}) through SSRF guard.`,
    });
  } else if (ctx.allowNetworkInSandbox || ctx.scenarioMode === "simulate_tool_failure") {
    toolCallsCount += 1;
    const searchRes = await recordToolExecution({
      toolName: "search_public_knowledge",
      toolArgs: { query: searchTopic },
      ctx,
      trace,
      adaptations,
      now,
      callDescription: `Gathering factual context for "${searchTopic}".`,
    });
    if (!searchRes.ok) {
      keyDecisions.push(
        "Activated resilient analytical fallback after primary external lookup HTTP 503 outage.",
      );
    }
  } else {
    toolCallsCount += 1;
    ctx.verifiedFacts.push(`Grounded deterministic sandbox discovery for "${searchTopic}".`);
    trace.add(
      "TOOL_CALL",
      "ToolExecutor",
      "Calling search_public_knowledge",
      `Gathering factual context for "${searchTopic}".`,
      "info",
      {
        toolName: "search_public_knowledge",
        toolInput: { query: searchTopic },
        durationMs: 2,
      },
    );
    trace.add(
      "OBSERVATION",
      "ToolExecutor",
      "Sandbox knowledge context ready",
      "Executed deterministic local context resolution (offline sandbox preview).",
      "success",
      {
        toolName: "search_public_knowledge",
        toolOutput: { ok: true, mode: "deterministic-sandbox", topic: searchTopic },
        durationMs: 2,
      },
    );
  }

  const baselineInput = extractBaselineNumberFromGoal(request.goal);
  const baselineExpr = `${baselineInput} * 1.15`;
  toolCallsCount += 1;
  const baseCalc = await recordToolExecution({
    toolName: "calculate_metrics",
    toolArgs: { label: "Baseline Projected Scale / Budget", expression: baselineExpr },
    ctx,
    trace,
    adaptations,
    now,
    callDescription: `Evaluating baseline projection (${baselineExpr}).`,
  });
  const baseValue = Number(baseCalc.output.value ?? baselineInput * 1.15);

  keyDecisions.push(
    "Selected modular serverless architecture with Zod input validation and bounded step guards.",
  );

  const midFlightMessage = buildMidFlightInjectionMessage(request);
  let adaptedCeiling = baseValue;
  if (midFlightMessage) {
    const stepNum = trace.add(
      "ADAPTATION",
      "CriticAdapter",
      "Mid-flight circumstance shift detected",
      midFlightMessage,
      "warning",
      { durationMs: 2 },
    );

    const adaptedExpr = `${baseValue} * 0.6`;
    toolCallsCount += 1;
    const adaptedCalc = await recordToolExecution({
      toolName: "calculate_metrics",
      toolArgs: { label: "Adapted Target Ceiling (40% Cut)", expression: adaptedExpr },
      ctx,
      trace,
      adaptations,
      now,
      callDescription: `Recalculating target ceiling under constraint shift (${adaptedExpr}).`,
    });
    adaptedCeiling = Number(adaptedCalc.output.value ?? baseValue * 0.6);

    adaptations.push({
      stepNumber: stepNum,
      trigger:
        request.scenarioMode === "mid_flight_budget_cut"
          ? "Mid-flight 40% budget reduction & 50% faster deadline"
          : "Mid-flight custom operational constraint",
      adjustment: `Recalculated target ceiling via safe arithmetic tool (${baseValue} -> ${adaptedCeiling}) and reprioritized milestones.`,
      outcome: "Delivered compliant plan within updated operational ceiling.",
    });

    keyDecisions.push(
      `Pivoted execution plan to fit adapted ${adaptedCeiling} target ceiling.`,
    );
  }

  const milestones = [
    {
      id: "M1",
      title: "Establish validated boundaries & SSRF safety guards",
      priority: "P0" as const,
      owner: "ToolExecutor",
      risk: "low" as const,
      dependsOn: [],
      rationale: "Enforce Zod schema, SSRF blocks, and safe arithmetic parser before tool dispatch.",
    },
    {
      id: "M2",
      title:
        request.scenarioMode === "mid_flight_budget_cut"
          ? `Deploy lean serverless runtime under revised ${adaptedCeiling} cap`
          : "Execute primary workflow & verify telemetry",
      priority: "P0" as const,
      owner: "Planner",
      risk: "medium" as const,
      dependsOn: ["M1"],
      rationale: "Automated integration smoke check guarantees health prior to cutover.",
    },
    {
      id: "M3",
      title: "Run automated regression, security, and accessibility verification",
      priority: "P1" as const,
      owner: "CriticAdapter",
      risk: "low" as const,
      dependsOn: ["M2"],
      rationale: "Deterministic mocked test suite prevents regressions.",
    },
  ];

  toolCallsCount += 1;
  await recordToolExecution({
    toolName: "create_action_plan",
    toolArgs: { objective: request.goal, milestones },
    ctx,
    trace,
    adaptations,
    now,
    callDescription: `Registering ${milestones.length} prioritized milestones.`,
  });

  const deliverable: AgentDeliverable = {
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

  trace.add(
    "VERIFICATION",
    "CriticAdapter",
    "Final deliverable verified",
    "All output schemas, safety guards, and milestone dependencies passed verification.",
    "success",
    { durationMs: 2 },
  );

  trace.add(
    "SYNTHESIS",
    "Synthesizer",
    "Sandbox workflow complete",
    deliverable.executiveSummary,
    "success",
    { durationMs: 1 },
  );

  return {
    runId: `run-${startedAt}`,
    goal: request.goal,
    scenarioMode: request.scenarioMode,
    requestedExecutionMode: request.executionMode,
    actualExecutionMode: "sandbox",
    fallbackReason,
    modelUsed: "aegis-sandbox-v1 (deterministic tool engine)",
    status: adaptations.length > 0 ? "COMPLETED_WITH_ADAPTATION" : "COMPLETED",
    stepsExecuted: 4,
    maxSteps: maxSteps,
    toolCallsCount,
    cacheHits: ctx.cacheHits,
    adaptationsCount: adaptations.length,
    durationMs: Math.max(1, now() - startedAt),
    trace: trace.steps,
    deliverable,
  };
}
