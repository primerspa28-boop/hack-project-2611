import {
  buildToolErrorResult,
  handleCalculateMetrics,
  handleCreateActionPlan,
  handleInspectPublicUrl,
  handleSearchPublicKnowledge,
  type ToolDispatchResult,
  type ToolExecutionContext,
  type ToolHandlerOutcome,
} from "./tool-handlers";

export { TOOL_DECLARATIONS } from "./tool-declarations";
export type { ToolDispatchResult, ToolExecutionContext } from "./tool-handlers";

const CACHEABLE_TOOLS = new Set([
  "search_public_knowledge",
  "inspect_public_url",
  "calculate_metrics",
]);

function buildCacheKey(toolName: string, args: Record<string, unknown>): string {
  const ordered = Object.keys(args)
    .sort()
    .reduce<Record<string, unknown>>((acc, key) => {
      acc[key] = args[key];
      return acc;
    }, {});
  return `${toolName}:${JSON.stringify(ordered)}`;
}

async function dispatchToolHandler(
  toolName: string,
  rawArgs: Record<string, unknown>,
  ctx: ToolExecutionContext,
): Promise<ToolHandlerOutcome> {
  switch (toolName) {
    case "search_public_knowledge":
      return handleSearchPublicKnowledge(rawArgs, ctx);
    case "inspect_public_url":
      return handleInspectPublicUrl(rawArgs, ctx);
    case "calculate_metrics":
      return handleCalculateMetrics(rawArgs, ctx);
    case "create_action_plan":
      return handleCreateActionPlan(rawArgs, ctx);
    default:
      return buildToolErrorResult("UNKNOWN_TOOL", `Tool "${toolName}" is not registered.`);
  }
}

/**
 * Executes a declared autonomous agent tool with Zod validation, safety guards,
 * and per-run result caching to eliminate redundant network/compute calls.
 */
export async function executeAgentTool(
  toolName: string,
  rawArgs: Record<string, unknown>,
  ctx: ToolExecutionContext,
): Promise<ToolDispatchResult> {
  const cacheable = CACHEABLE_TOOLS.has(toolName);
  const cacheKey = buildCacheKey(toolName, rawArgs);

  const bypassCacheForOutage =
    toolName === "search_public_knowledge" &&
    ctx.scenarioMode === "simulate_tool_failure" &&
    ctx.simulatedFailureRemaining > 0;

  if (cacheable && !bypassCacheForOutage) {
    const cached = ctx.cache.get(cacheKey);
    if (cached) {
      ctx.cacheHits += 1;
      return { toolName, ok: Boolean(cached.ok), cached: true, output: cached };
    }
  }

  const outcome = await dispatchToolHandler(toolName, rawArgs, ctx);

  if (cacheable && outcome.ok) {
    ctx.cache.set(cacheKey, outcome.output);
  }

  return { toolName, ok: outcome.ok, cached: false, output: outcome.output };
}
