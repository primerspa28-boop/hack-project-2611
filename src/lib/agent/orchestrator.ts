import { GoogleGenAI, type Content, type GenerateContentResponse, type Part } from "@google/genai";
import {
  buildMidFlightInjectionMessage,
  combineRequestedConstraints,
  parseModelDeliverable,
} from "./deliverable";
import { runSandboxWorkflow } from "./sandbox";
import type {
  AdaptationEntry,
  AgentRunRequest,
  AgentRunResponse,
} from "./schemas";
import { sanitizeErrorMessage } from "./security";
import { TOOL_DECLARATIONS, executeAgentTool, type ToolExecutionContext } from "./tools";
import { appendToolTrace, createTraceBuilder } from "./trace";

export const MAX_AGENT_STEPS = 8;
const GEMINI_TURN_TIMEOUT_MS = 25_000;

/**
 * Error thrown when live Gemini execution is explicitly requested without an API key.
 */
export class ConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigurationError";
  }
}

export interface GeminiClientLike {
  models: {
    generateContent: (params: {
      model: string;
      contents: Content[] | string;
      config?: Record<string, unknown>;
    }) => Promise<Pick<GenerateContentResponse, "text" | "functionCalls" | "candidates">>;
  };
}

export interface OrchestratorDeps {
  aiClient?: GeminiClientLike;
  fetchImpl?: typeof fetch;
  now?: () => number;
  allowNetworkInSandbox?: boolean;
  turnTimeoutMs?: number;
}

const SYSTEM_INSTRUCTION = `You are AegisOps, an autonomous multi-agent AI operations and research system (Planner -> ToolExecutor -> CriticAdapter -> Synthesizer).
Your responsibility is to independently plan, invoke tools, verify observations, adapt to failures or changing constraints, and deliver a rigorous execution report.

Operational rules:
1. Always call tools before making factual or quantitative claims.
   - Use "search_public_knowledge" or "inspect_public_url" to gather factual evidence.
   - Use "calculate_metrics" for any quantitative projections, savings, capacities, or timelines.
   - Use "create_action_plan" before finishing to register concrete P0/P1/P2/P3 milestones with risk ratings and rationale.
2. If any tool returns { ok: false }, NEVER crash or repeat the identical failing request. Acknowledge the failure, adapt your plan, and pursue an alternative tool or refined query.
3. If a mid-flight constraint or circumstance shift is injected during execution, pause your original assumptions, recalculate impacted numbers via "calculate_metrics", and update your milestones via "create_action_plan".
4. When you have completed all tool steps, respond ONLY with a valid JSON object matching:
{
  "executiveSummary": string,
  "keyDecisions": [string],
  "verifiedFacts": [string],
  "adaptationLog": [{ "stepNumber": number, "trigger": string, "adjustment": string, "outcome": string }],
  "verificationChecklist": [{ "check": string, "passed": boolean, "note": string }]
}`;

async function generateWithTimeout(
  aiClient: GeminiClientLike,
  params: {
    model: string;
    contents: Content[];
    config: Record<string, unknown>;
  },
  timeoutMs: number,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      aiClient.models.generateContent(params),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Gemini turn timed out after ${timeoutMs} ms.`)),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function runWithGemini(
  request: AgentRunRequest,
  aiClient: GeminiClientLike,
  model: string,
  ctx: ToolExecutionContext,
  now: () => number,
  turnTimeoutMs: number,
): Promise<AgentRunResponse> {
  const startedAt = now();
  const trace = createTraceBuilder(now);
  const adaptations: AdaptationEntry[] = [];
  let toolCallsCount = 0;

  trace.add(
    "PLANNING",
    "Planner",
    "Decomposing objective into autonomous plan",
    `Initializing Gemini multi-agent loop (${model}) for goal: "${request.goal}" in "${request.scenarioMode}" scenario.`,
    "info",
  );

  const initialConstraints = combineRequestedConstraints(request);
  const initialPrompt = [
    `Objective: ${request.goal}`,
    initialConstraints.length > 0
      ? `Initial operating constraints: ${initialConstraints.join("; ")}`
      : null,
    `Execute multi-step tool research, quantitative evaluation, and create an action plan before returning your final JSON report.`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const contents: Content[] = [{ role: "user", parts: [{ text: initialPrompt }] }];
  let circumstanceInjected = false;
  let finalRawText = "";
  let completedNormally = false;
  let stepsExecuted = 0;

  for (let turn = 1; turn <= MAX_AGENT_STEPS; turn += 1) {
    stepsExecuted = turn;
    const response = await generateWithTimeout(
      aiClient,
      {
        model,
        contents,
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
          temperature: 0.2,
        },
      },
      turnTimeoutMs,
    );

    const calls = response.functionCalls ?? [];
    if (calls.length === 0) {
      finalRawText = response.text ?? "";
      completedNormally = true;
      break;
    }

    const modelContent = response.candidates?.[0]?.content;
    if (modelContent) {
      contents.push(modelContent);
    }

    // Execute independent tool calls in parallel, then record trace deterministically in call order
    const dispatched = await Promise.all(
      calls.map(async (call) => {
        const toolName = call.name ?? "unknown_tool";
        const toolArgs =
          call.args && typeof call.args === "object"
            ? (call.args as Record<string, unknown>)
            : {};
        const start = now();
        const result = await executeAgentTool(toolName, toolArgs, ctx);
        const durationMs = Math.max(1, now() - start);
        return { toolName, toolArgs, result, durationMs };
      }),
    );

    const functionResponseParts: Part[] = [];
    for (const item of dispatched) {
      toolCallsCount += 1;
      appendToolTrace({
        toolName: item.toolName,
        toolArgs: item.toolArgs,
        result: item.result,
        durationMs: item.durationMs,
        trace,
        adaptations,
      });
      functionResponseParts.push({
        functionResponse: {
          name: item.toolName,
          response: item.result.ok
            ? { output: item.result.output }
            : { error: item.result.output },
        },
      });
    }

    if (!circumstanceInjected) {
      const injection = buildMidFlightInjectionMessage(request);
      if (injection) {
        circumstanceInjected = true;
        const stepNum = trace.add(
          "ADAPTATION",
          "CriticAdapter",
          "Mid-flight circumstance shift injected",
          injection,
          "warning",
          { durationMs: 1 },
        );
        adaptations.push({
          stepNumber: stepNum,
          trigger:
            request.scenarioMode === "mid_flight_budget_cut"
              ? "Mid-flight 40% budget cut & 50% timeline compression"
              : "Mid-flight custom operational constraint",
          adjustment:
            "Injected updated constraints into Gemini reasoning loop for metric recalculation and plan revision.",
          outcome: "Subsequent turn adapted calculations and milestones.",
        });
        functionResponseParts.push({ text: injection });
      }
    }

    contents.push({
      role: "user",
      parts: functionResponseParts,
    });
  }

  if (!completedNormally) {
    const stepNum = trace.add(
      "ADAPTATION",
      "CriticAdapter",
      "Bounded step guard triggered",
      `Reached maximum ${MAX_AGENT_STEPS} reasoning turns; synthesizing final verified deliverable.`,
      "warning",
      { durationMs: 1 },
    );
    adaptations.push({
      stepNumber: stepNum,
      trigger: `Reached MAX_AGENT_STEPS (${MAX_AGENT_STEPS})`,
      adjustment: "Terminated iterative tool loop safely to guarantee bounded latency and cost.",
      outcome: "Synthesized deliverable from verified metrics and milestones collected so far.",
    });
  }

  const deliverable = parseModelDeliverable(
    finalRawText,
    request.goal,
    ctx,
    adaptations,
    MAX_AGENT_STEPS,
  );

  trace.add(
    "VERIFICATION",
    "CriticAdapter",
    "Validating deliverable schema & constraints",
    `Verified ${deliverable.actionItems.length} action item(s), ${deliverable.metricsEvaluated.length} metric(s), and ${deliverable.adaptationLog.length} adaptation record(s).`,
    "success",
  );

  trace.add(
    "SYNTHESIS",
    "Synthesizer",
    "Autonomous execution complete",
    deliverable.executiveSummary,
    "success",
  );

  return {
    runId: `run-${startedAt}`,
    goal: request.goal,
    scenarioMode: request.scenarioMode,
    requestedExecutionMode: request.executionMode,
    actualExecutionMode: "live",
    modelUsed: model,
    status: adaptations.length > 0 ? "COMPLETED_WITH_ADAPTATION" : "COMPLETED",
    stepsExecuted,
    maxSteps: MAX_AGENT_STEPS,
    toolCallsCount,
    cacheHits: ctx.cacheHits,
    adaptationsCount: adaptations.length,
    durationMs: Math.max(1, now() - startedAt),
    trace: trace.steps,
    deliverable,
  };
}

/**
 * Main entrypoint for executing an autonomous multi-step agent workflow.
 * Selects Live Gemini Function Calling when configured, with automatic fallback in "auto" mode.
 */
export async function runAutonomousAgent(
  request: AgentRunRequest,
  deps?: OrchestratorDeps,
): Promise<AgentRunResponse> {
  const now = deps?.now ?? Date.now;
  const fetchImpl = deps?.fetchImpl ?? fetch;
  const turnTimeoutMs = deps?.turnTimeoutMs ?? GEMINI_TURN_TIMEOUT_MS;
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";

  const ctx: ToolExecutionContext = {
    scenarioMode: request.scenarioMode,
    simulatedFailureRemaining: request.scenarioMode === "simulate_tool_failure" ? 1 : 0,
    fetchImpl,
    cache: new Map(),
    evaluatedMetrics: [],
    plannedItems: [],
    verifiedFacts: [],
    cacheHits: 0,
    allowNetworkInSandbox: deps?.allowNetworkInSandbox ?? false,
  };

  const hasLiveClient = Boolean(deps?.aiClient || apiKey);

  if (request.executionMode === "live" && !hasLiveClient) {
    throw new ConfigurationError(
      "GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in .env.local or switch execution mode to Auto/Sandbox.",
    );
  }

  const useLive =
    request.executionMode === "live" ||
    (request.executionMode === "auto" && hasLiveClient);

  if (useLive) {
    const aiClient: GeminiClientLike =
      deps?.aiClient ?? new GoogleGenAI({ apiKey: apiKey! });

    try {
      return await runWithGemini(request, aiClient, model, ctx, now, turnTimeoutMs);
    } catch (err) {
      if (request.executionMode === "auto") {
        const safeErr = sanitizeErrorMessage(err);
        return runSandboxWorkflow({
          request,
          ctx: {
            ...ctx,
            simulatedFailureRemaining:
              request.scenarioMode === "simulate_tool_failure" ? 1 : 0,
            evaluatedMetrics: [],
            plannedItems: [],
            verifiedFacts: [],
            cacheHits: 0,
            cache: new Map(),
          },
          now,
          maxSteps: MAX_AGENT_STEPS,
          fallbackReason: `Live Gemini unavailable (${safeErr}); seamlessly failed over to deterministic sandbox tool engine.`,
        });
      }
      throw new Error(sanitizeErrorMessage(err));
    }
  }

  const fallbackReason =
    request.executionMode === "auto" && !hasLiveClient
      ? "GEMINI_API_KEY not configured on server; ran deterministic sandbox tool engine."
      : undefined;

  return runSandboxWorkflow({
    request,
    ctx,
    now,
    maxSteps: MAX_AGENT_STEPS,
    fallbackReason,
  });
}
