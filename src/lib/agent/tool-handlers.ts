import { z } from "zod";
import {
  fetchFollowingSafeRedirects,
  fetchWithTimeout,
  readResponseBoundedText,
} from "./http-fetch";
import {
  ActionItemSchema,
  type ActionItem,
  type EvaluatedMetric,
  type ScenarioMode,
} from "./schemas";
import {
  safeEvaluateExpression,
  stripHtmlToPlainText,
  validateSafeExternalUrl,
} from "./security";

/**
 * Shared mutable execution context scoped to a single autonomous run.
 */
export interface ToolExecutionContext {
  scenarioMode: ScenarioMode;
  simulatedFailureRemaining: number;
  fetchImpl: typeof fetch;
  cache: Map<string, Record<string, unknown>>;
  evaluatedMetrics: EvaluatedMetric[];
  plannedItems: ActionItem[];
  verifiedFacts: string[];
  cacheHits: number;
  allowNetworkInSandbox?: boolean;
}

/**
 * Standardized outcome returned by tool dispatch.
 */
export interface ToolDispatchResult {
  toolName: string;
  ok: boolean;
  cached: boolean;
  output: Record<string, unknown>;
}

export type ToolHandlerOutcome = { ok: boolean; output: Record<string, unknown> };

const SearchArgsSchema = z.object({ query: z.string().trim().min(2).max(120) });
const InspectUrlArgsSchema = z.object({ url: z.string().trim().min(8).max(2048) });
const CalculateArgsSchema = z.object({
  label: z.string().trim().min(2).max(120),
  expression: z.string().trim().min(1).max(200),
});
const CreatePlanArgsSchema = z.object({
  objective: z.string().trim().min(4).max(300),
  milestones: z.array(ActionItemSchema).min(1).max(12),
});

/**
 * Builds a structured tool error response payload.
 */
export function buildToolErrorResult(
  errorCode: string,
  error: string,
  extra?: Record<string, unknown>,
): { ok: false; output: Record<string, unknown> } {
  return { ok: false, output: { ok: false, errorCode, error, ...extra } };
}

function parseToolArgs<T>(
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  rawArgs: Record<string, unknown>,
  fallbackMessage: string,
): { ok: true; data: T } | { ok: false; response: { ok: false; output: Record<string, unknown> } } {
  const parsed = schema.safeParse(rawArgs);
  if (!parsed.success) {
    return {
      ok: false,
      response: buildToolErrorResult(
        "INVALID_ARGS",
        parsed.error.issues[0]?.message ?? fallbackMessage,
      ),
    };
  }
  return { ok: true, data: parsed.data };
}

/**
 * Queries public Wikipedia REST search with simulated outage support.
 */
export async function handleSearchPublicKnowledge(
  rawArgs: Record<string, unknown>,
  ctx: ToolExecutionContext,
): Promise<ToolHandlerOutcome> {
  const parsed = parseToolArgs(SearchArgsSchema, rawArgs, "Invalid search query.");
  if (!parsed.ok) return parsed.response;

  if (ctx.scenarioMode === "simulate_tool_failure" && ctx.simulatedFailureRemaining > 0) {
    ctx.simulatedFailureRemaining -= 1;
    return buildToolErrorResult(
      "TOOL_UNAVAILABLE",
      "Simulated upstream knowledge API 503 outage during primary lookup. Trigger adaptive recovery.",
      {
        recoveryHint:
          "Record adaptation reasoning, switch to fallback analytical calculation, retry once with refined query, or inspect a trusted public URL.",
      },
    );
  }

  const endpoint = new URL("https://en.wikipedia.org/w/api.php");
  endpoint.searchParams.set("action", "query");
  endpoint.searchParams.set("list", "search");
  endpoint.searchParams.set("srsearch", parsed.data.query);
  endpoint.searchParams.set("format", "json");
  endpoint.searchParams.set("srlimit", "3");

  try {
    const response = await fetchWithTimeout(ctx.fetchImpl, endpoint.toString(), {
      headers: {
        Accept: "application/json",
        "User-Agent": "AegisOps-AutonomousAgent/1.0 (PromptWars)",
      },
    });

    if (!response.ok) {
      return buildToolErrorResult(
        "UPSTREAM_HTTP_ERROR",
        `Knowledge API returned HTTP ${response.status}`,
        { status: response.status },
      );
    }

    const payload = (await response.json()) as {
      query?: { search?: Array<{ title?: string; snippet?: string; pageid?: number }> };
    };

    const hits = (payload.query?.search ?? []).slice(0, 3).map((item) => ({
      title: item.title ?? "Untitled",
      snippet: stripHtmlToPlainText(item.snippet ?? "", 280),
      url: item.pageid
        ? `https://en.wikipedia.org/?curid=${item.pageid}`
        : "https://en.wikipedia.org",
    }));

    for (const hit of hits) {
      if (hit.snippet) ctx.verifiedFacts.push(`${hit.title}: ${hit.snippet}`);
    }

    return {
      ok: true,
      output: {
        ok: true,
        source: "wikipedia-rest",
        query: parsed.data.query,
        hitCount: hits.length,
        hits,
      },
    };
  } catch (err) {
    return buildToolErrorResult(
      "NETWORK_ERROR",
      err instanceof Error ? err.message : "Network request failed.",
    );
  }
}

/**
 * Fetches and sanitizes an SSRF-validated public HTTPS page.
 */
export async function handleInspectPublicUrl(
  rawArgs: Record<string, unknown>,
  ctx: ToolExecutionContext,
): Promise<ToolHandlerOutcome> {
  const parsed = parseToolArgs(InspectUrlArgsSchema, rawArgs, "Invalid URL argument.");
  if (!parsed.ok) return parsed.response;

  let safeUrl: string;
  try {
    safeUrl = validateSafeExternalUrl(parsed.data.url);
  } catch (err) {
    return buildToolErrorResult(
      "SSRF_BLOCKED",
      err instanceof Error ? err.message : "Unsafe URL rejected.",
    );
  }

  try {
    const fetched = await fetchFollowingSafeRedirects(ctx.fetchImpl, safeUrl);
    if (!fetched.ok) {
      return buildToolErrorResult(fetched.errorCode, fetched.error);
    }

    const { response, finalUrl } = fetched;
    if (!response.ok) {
      return buildToolErrorResult(
        "UPSTREAM_HTTP_ERROR",
        `Remote server returned HTTP ${response.status}.`,
        { status: response.status },
      );
    }

    const contentType = response.headers.get("content-type") ?? "text/plain";
    const rawBody = await readResponseBoundedText(response);
    const excerpt = contentType.includes("html")
      ? stripHtmlToPlainText(rawBody, 2200)
      : rawBody.slice(0, 2200).trim();

    if (excerpt) {
      ctx.verifiedFacts.push(`Inspected ${finalUrl}: ${excerpt.slice(0, 220)}`);
    }

    return {
      ok: true,
      output: { ok: true, finalUrl, contentType, excerpt },
    };
  } catch (err) {
    return buildToolErrorResult(
      "FETCH_ERROR",
      err instanceof Error ? err.message : "Failed to inspect URL.",
    );
  }
}

/**
 * Evaluates a validated arithmetic expression via the safe parser and records the metric.
 */
export function handleCalculateMetrics(
  rawArgs: Record<string, unknown>,
  ctx: ToolExecutionContext,
): ToolHandlerOutcome {
  const parsed = parseToolArgs(CalculateArgsSchema, rawArgs, "Invalid calculation parameters.");
  if (!parsed.ok) return parsed.response;

  try {
    const value = Number(safeEvaluateExpression(parsed.data.expression).toFixed(6));
    ctx.evaluatedMetrics.push({
      label: parsed.data.label,
      expression: parsed.data.expression,
      value,
    });
    ctx.verifiedFacts.push(`${parsed.data.label}: ${value} (${parsed.data.expression})`);
    return {
      ok: true,
      output: { ok: true, label: parsed.data.label, expression: parsed.data.expression, value },
    };
  } catch (err) {
    return buildToolErrorResult(
      "MATH_VALIDATION_ERROR",
      err instanceof Error ? err.message : "Arithmetic evaluation failed.",
    );
  }
}

/**
 * Registers validated milestones in the run context.
 */
export function handleCreateActionPlan(
  rawArgs: Record<string, unknown>,
  ctx: ToolExecutionContext,
): ToolHandlerOutcome {
  const parsed = parseToolArgs(CreatePlanArgsSchema, rawArgs, "Invalid action plan structure.");
  if (!parsed.ok) return parsed.response;

  ctx.plannedItems = parsed.data.milestones;
  return {
    ok: true,
    output: {
      ok: true,
      objective: parsed.data.objective,
      milestoneCount: parsed.data.milestones.length,
      milestones: parsed.data.milestones,
    },
  };
}
