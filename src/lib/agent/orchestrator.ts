import { GoogleGenAI } from "@google/genai";
import {
  MAX_AGENT_STEPS,
  runWithGemini,
  type GeminiClientLike,
} from "./gemini-runner";
import { runSandboxWorkflow } from "./sandbox";
import type { AgentRunRequest, AgentRunResponse } from "./schemas";
import { sanitizeErrorMessage } from "./security";
import type { ToolExecutionContext } from "./tools";

export { MAX_AGENT_STEPS, type GeminiClientLike } from "./gemini-runner";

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

/**
 * Optional dependency overrides used for deterministic testing and custom runtimes.
 */
export interface OrchestratorDeps {
  aiClient?: GeminiClientLike;
  fetchImpl?: typeof fetch;
  now?: () => number;
  allowNetworkInSandbox?: boolean;
  turnTimeoutMs?: number;
}

function createFreshToolContext(
  request: AgentRunRequest,
  fetchImpl: typeof fetch,
  allowNetworkInSandbox: boolean,
): ToolExecutionContext {
  return {
    scenarioMode: request.scenarioMode,
    simulatedFailureRemaining: request.scenarioMode === "simulate_tool_failure" ? 1 : 0,
    fetchImpl,
    cache: new Map(),
    evaluatedMetrics: [],
    plannedItems: [],
    verifiedFacts: [],
    cacheHits: 0,
    allowNetworkInSandbox,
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
  const allowNetworkInSandbox = deps?.allowNetworkInSandbox ?? false;
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";

  const liveClient = deps?.aiClient ?? (apiKey ? new GoogleGenAI({ apiKey }) : undefined);

  if (request.executionMode === "live" && !liveClient) {
    throw new ConfigurationError(
      "GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in .env.local or switch execution mode to Auto/Sandbox.",
    );
  }

  const useLive =
    liveClient !== undefined &&
    (request.executionMode === "live" || request.executionMode === "auto");

  if (useLive) {
    const liveCtx = createFreshToolContext(request, fetchImpl, allowNetworkInSandbox);
    try {
      return await runWithGemini(request, liveClient, model, liveCtx, now, turnTimeoutMs);
    } catch (err) {
      if (request.executionMode === "auto") {
        const safeErr = sanitizeErrorMessage(err);
        return runSandboxWorkflow({
          request,
          ctx: createFreshToolContext(request, fetchImpl, allowNetworkInSandbox),
          now,
          maxSteps: MAX_AGENT_STEPS,
          fallbackReason: `Live Gemini unavailable (${safeErr}); seamlessly failed over to deterministic sandbox tool engine.`,
        });
      }
      throw new Error(sanitizeErrorMessage(err));
    }
  }

  const fallbackReason =
    request.executionMode === "auto" && !liveClient
      ? "GEMINI_API_KEY not configured on server; ran deterministic sandbox tool engine."
      : undefined;

  return runSandboxWorkflow({
    request,
    ctx: createFreshToolContext(request, fetchImpl, allowNetworkInSandbox),
    now,
    maxSteps: MAX_AGENT_STEPS,
    fallbackReason,
  });
}
