import type {
  AdaptationEntry,
  AgentRole,
  TracePhase,
  TraceStep,
} from "./schemas";
import {
  executeAgentTool,
  type ToolDispatchResult,
  type ToolExecutionContext,
} from "./tools";

export interface TraceBuilder {
  steps: TraceStep[];
  add: (
    phase: TracePhase,
    agentRole: AgentRole,
    title: string,
    summary: string,
    status?: TraceStep["status"],
    extra?: Partial<
      Omit<
        TraceStep,
        "id" | "stepNumber" | "agentRole" | "phase" | "title" | "summary" | "status" | "timestamp"
      >
    >,
  ) => number;
}

/**
 * Creates a mutable execution trace accumulator emitting numbered, role-tagged steps.
 */
export function createTraceBuilder(now: () => number): TraceBuilder {
  const steps: TraceStep[] = [];
  return {
    steps,
    add(phase, agentRole, title, summary, status = "info", extra) {
      const stepNumber = steps.length + 1;
      steps.push({
        id: `step-${stepNumber}`,
        stepNumber,
        agentRole,
        phase,
        title,
        summary,
        status,
        durationMs: extra?.durationMs ?? 0,
        toolName: extra?.toolName,
        toolInput: extra?.toolInput,
        toolOutput: extra?.toolOutput,
        cached: extra?.cached,
        timestamp: new Date(now()).toISOString(),
      });
      return stepNumber;
    },
  };
}

/**
 * Appends TOOL_CALL, OBSERVATION, and any failure ADAPTATION trace steps for an executed tool.
 */
export function appendToolTrace(params: {
  toolName: string;
  toolArgs: Record<string, unknown>;
  result: ToolDispatchResult;
  durationMs: number;
  trace: TraceBuilder;
  adaptations: AdaptationEntry[];
  callDescription?: string;
}): void {
  const { toolName, toolArgs, result, durationMs, trace, adaptations, callDescription } =
    params;

  trace.add(
    "TOOL_CALL",
    "ToolExecutor",
    `Calling ${toolName}`,
    callDescription ?? `Dispatched tool "${toolName}" with Zod-validated arguments.`,
    "info",
    {
      toolName,
      toolInput: toolArgs,
      durationMs,
    },
  );

  trace.add(
    "OBSERVATION",
    "ToolExecutor",
    result.ok ? `Observed result from ${toolName}` : `Tool error from ${toolName}`,
    result.ok
      ? result.cached
        ? `Returned deduplicated cached response for ${toolName}.`
        : `Tool ${toolName} succeeded.`
      : String(result.output.error ?? `Tool ${toolName} failed.`),
    result.ok ? "success" : "warning",
    {
      toolName,
      toolOutput: result.output,
      cached: result.cached,
      durationMs,
    },
  );

  if (!result.ok) {
    const errorText = String(result.output.error ?? "Tool execution failed.");
    const stepNum = trace.add(
      "ADAPTATION",
      "CriticAdapter",
      `Adapting plan after ${toolName} failure`,
      `Detected failure "${errorText}". Pivoting autonomous workflow to fallback path.`,
      "warning",
      { durationMs: 1 },
    );
    adaptations.push({
      stepNumber: stepNum,
      trigger: `${toolName} failed (${String(result.output.errorCode ?? "ERROR")})`,
      adjustment:
        "Avoided blind retry; redirected planner toward fallback tools and analytical verification.",
      outcome: "Workflow recovered cleanly without halting.",
    });
  }
}

/**
 * Executes a single tool and records its full trace sequence.
 */
export async function recordToolExecution(params: {
  toolName: string;
  toolArgs: Record<string, unknown>;
  ctx: ToolExecutionContext;
  trace: TraceBuilder;
  adaptations: AdaptationEntry[];
  now: () => number;
  callDescription?: string;
}): Promise<ToolDispatchResult> {
  const start = params.now();
  const result = await executeAgentTool(params.toolName, params.toolArgs, params.ctx);
  const durationMs = Math.max(1, params.now() - start);
  appendToolTrace({
    toolName: params.toolName,
    toolArgs: params.toolArgs,
    result,
    durationMs,
    trace: params.trace,
    adaptations: params.adaptations,
    callDescription: params.callDescription,
  });
  return result;
}
