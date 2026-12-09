import { Type, type FunctionDeclaration } from "@google/genai";
import { z } from "zod";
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

const FETCH_TIMEOUT_MS = 5000;
const MAX_FETCH_BYTES = 32_768;
const MAX_REDIRECTS = 2;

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

export interface ToolDispatchResult {
  toolName: string;
  ok: boolean;
  cached: boolean;
  output: Record<string, unknown>;
}

/**
 * Gemini Function Calling declarations exposed to the autonomous orchestrator.
 */
export const TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "search_public_knowledge",
    description:
      "Search public encyclopedic and technical knowledge via Wikipedia REST search to gather factual background on technologies, standards, or concepts.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: "Concise search query (2 to 80 characters).",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "inspect_public_url",
    description:
      "Fetch and extract clean plain-text summary from a public HTTPS webpage with SSRF validation and byte caps.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        url: {
          type: Type.STRING,
          description: "Public HTTPS URL to inspect.",
        },
      },
      required: ["url"],
    },
  },
  {
    name: "calculate_metrics",
    description:
      "Safely evaluate quantitative arithmetic expressions (budgets, capacities, percentages, cost reductions, latency targets).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        label: {
          type: Type.STRING,
          description: "Human-readable name of the metric being computed.",
        },
        expression: {
          type: Type.STRING,
          description: "Arithmetic expression using numbers and + - * / % ( ).",
        },
      },
      required: ["label", "expression"],
    },
  },
  {
    name: "create_action_plan",
    description:
      "Register a structured, prioritized, dependency-aware action plan with risk ratings and rationale.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        objective: {
          type: Type.STRING,
          description: "Summary objective for this plan.",
        },
        milestones: {
          type: Type.ARRAY,
          description: "Ordered list of actionable milestones.",
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              title: { type: Type.STRING },
              priority: { type: Type.STRING, enum: ["P0", "P1", "P2", "P3"] },
              owner: { type: Type.STRING },
              risk: { type: Type.STRING, enum: ["low", "medium", "high", "critical"] },
              dependsOn: { type: Type.ARRAY, items: { type: Type.STRING } },
              rationale: { type: Type.STRING },
            },
            required: ["id", "title", "priority", "owner", "risk", "rationale"],
          },
        },
      },
      required: ["objective", "milestones"],
    },
  },
];

const SearchArgsSchema = z.object({
  query: z.string().trim().min(2).max(120),
});

const InspectUrlArgsSchema = z.object({
  url: z.string().trim().min(8).max(2048),
});

const CalculateArgsSchema = z.object({
  label: z.string().trim().min(2).max(120),
  expression: z.string().trim().min(1).max(200),
});

const CreatePlanArgsSchema = z.object({
  objective: z.string().trim().min(4).max(300),
  milestones: z.array(ActionItemSchema).min(1).max(12),
});

function buildCacheKey(toolName: string, args: Record<string, unknown>): string {
  const ordered = Object.keys(args)
    .sort()
    .reduce<Record<string, unknown>>((acc, key) => {
      acc[key] = args[key];
      return acc;
    }, {});
  return `${toolName}:${JSON.stringify(ordered)}`;
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init?: RequestInit,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function readResponseBoundedText(response: Response): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    return text.slice(0, MAX_FETCH_BYTES);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let totalBytes = 0;
  let result = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_FETCH_BYTES) {
        const excess = totalBytes - MAX_FETCH_BYTES;
        const sliced = value.subarray(0, Math.max(0, value.byteLength - excess));
        result += decoder.decode(sliced, { stream: false });
        await reader.cancel();
        break;
      }
      result += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }

  return result;
}

async function handleSearchPublicKnowledge(
  rawArgs: Record<string, unknown>,
  ctx: ToolExecutionContext,
): Promise<{ ok: boolean; output: Record<string, unknown> }> {
  const parsed = SearchArgsSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return {
      ok: false,
      output: {
        ok: false,
        errorCode: "INVALID_ARGS",
        error: parsed.error.issues[0]?.message ?? "Invalid search query.",
      },
    };
  }

  if (ctx.scenarioMode === "simulate_tool_failure" && ctx.simulatedFailureRemaining > 0) {
    ctx.simulatedFailureRemaining -= 1;
    return {
      ok: false,
      output: {
        ok: false,
        errorCode: "TOOL_UNAVAILABLE",
        error:
          "Simulated upstream knowledge API 503 outage during primary lookup. Trigger adaptive recovery.",
        recoveryHint:
          "Record adaptation reasoning, switch to fallback analytical calculation, retry once with refined query, or inspect a trusted public URL.",
      },
    };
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
      return {
        ok: false,
        output: {
          ok: false,
          errorCode: "UPSTREAM_HTTP_ERROR",
          status: response.status,
          error: `Knowledge API returned HTTP ${response.status}`,
        },
      };
    }

    const payload = (await response.json()) as {
      query?: {
        search?: Array<{ title?: string; snippet?: string; pageid?: number }>;
      };
    };

    const hits = (payload.query?.search ?? []).slice(0, 3).map((item) => ({
      title: item.title ?? "Untitled",
      snippet: stripHtmlToPlainText(item.snippet ?? "", 280),
      url: item.pageid
        ? `https://en.wikipedia.org/?curid=${item.pageid}`
        : "https://en.wikipedia.org",
    }));

    for (const hit of hits) {
      if (hit.snippet) {
        ctx.verifiedFacts.push(`${hit.title}: ${hit.snippet}`);
      }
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
    return {
      ok: false,
      output: {
        ok: false,
        errorCode: "NETWORK_ERROR",
        error: err instanceof Error ? err.message : "Network request failed.",
      },
    };
  }
}

async function handleInspectPublicUrl(
  rawArgs: Record<string, unknown>,
  ctx: ToolExecutionContext,
): Promise<{ ok: boolean; output: Record<string, unknown> }> {
  const parsed = InspectUrlArgsSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return {
      ok: false,
      output: {
        ok: false,
        errorCode: "INVALID_ARGS",
        error: parsed.error.issues[0]?.message ?? "Invalid URL argument.",
      },
    };
  }

  let currentUrl: string;
  try {
    currentUrl = validateSafeExternalUrl(parsed.data.url);
  } catch (err) {
    return {
      ok: false,
      output: {
        ok: false,
        errorCode: "SSRF_BLOCKED",
        error: err instanceof Error ? err.message : "Unsafe URL rejected.",
      },
    };
  }

  try {
    let redirects = 0;
    let response: Response;

    while (true) {
      response = await fetchWithTimeout(ctx.fetchImpl, currentUrl, {
        redirect: "manual",
        headers: {
          Accept: "text/html,application/json,text/plain",
          "User-Agent": "AegisOps-AutonomousAgent/1.0",
        },
      });

      if (response.status >= 300 && response.status < 400) {
        if (redirects >= MAX_REDIRECTS) {
          return {
            ok: false,
            output: {
              ok: false,
              errorCode: "TOO_MANY_REDIRECTS",
              error: "Exceeded maximum safe redirect hops (2).",
            },
          };
        }
        const location = response.headers.get("location");
        if (!location) {
          return {
            ok: false,
            output: {
              ok: false,
              errorCode: "INVALID_REDIRECT",
              error: "Redirect response missing Location header.",
            },
          };
        }
        const resolved = new URL(location, currentUrl).toString();
        currentUrl = validateSafeExternalUrl(resolved);
        redirects += 1;
        continue;
      }
      break;
    }

    if (!response.ok) {
      return {
        ok: false,
        output: {
          ok: false,
          errorCode: "UPSTREAM_HTTP_ERROR",
          status: response.status,
          error: `Remote server returned HTTP ${response.status}.`,
        },
      };
    }

    const contentType = response.headers.get("content-type") ?? "text/plain";
    const rawBody = await readResponseBoundedText(response);
    const excerpt = contentType.includes("html")
      ? stripHtmlToPlainText(rawBody, 2200)
      : rawBody.slice(0, 2200).trim();

    if (excerpt) {
      ctx.verifiedFacts.push(`Inspected ${currentUrl}: ${excerpt.slice(0, 220)}`);
    }

    return {
      ok: true,
      output: {
        ok: true,
        finalUrl: currentUrl,
        contentType,
        excerpt,
      },
    };
  } catch (err) {
    return {
      ok: false,
      output: {
        ok: false,
        errorCode: "FETCH_ERROR",
        error: err instanceof Error ? err.message : "Failed to inspect URL.",
      },
    };
  }
}

function handleCalculateMetrics(
  rawArgs: Record<string, unknown>,
  ctx: ToolExecutionContext,
): { ok: boolean; output: Record<string, unknown> } {
  const parsed = CalculateArgsSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return {
      ok: false,
      output: {
        ok: false,
        errorCode: "INVALID_ARGS",
        error: parsed.error.issues[0]?.message ?? "Invalid calculation parameters.",
      },
    };
  }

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
      output: {
        ok: true,
        label: parsed.data.label,
        expression: parsed.data.expression,
        value,
      },
    };
  } catch (err) {
    return {
      ok: false,
      output: {
        ok: false,
        errorCode: "MATH_VALIDATION_ERROR",
        error: err instanceof Error ? err.message : "Arithmetic evaluation failed.",
      },
    };
  }
}

function handleCreateActionPlan(
  rawArgs: Record<string, unknown>,
  ctx: ToolExecutionContext,
): { ok: boolean; output: Record<string, unknown> } {
  const parsed = CreatePlanArgsSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return {
      ok: false,
      output: {
        ok: false,
        errorCode: "INVALID_ARGS",
        error: parsed.error.issues[0]?.message ?? "Invalid action plan structure.",
      },
    };
  }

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

/**
 * Executes a declared autonomous agent tool with Zod validation, safety guards,
 * and per-run result caching to eliminate redundant network/compute calls.
 */
export async function executeAgentTool(
  toolName: string,
  rawArgs: Record<string, unknown>,
  ctx: ToolExecutionContext,
): Promise<ToolDispatchResult> {
  const cacheable =
    toolName === "search_public_knowledge" ||
    toolName === "inspect_public_url" ||
    toolName === "calculate_metrics";
  const cacheKey = buildCacheKey(toolName, rawArgs);

  const bypassCacheForOutage =
    toolName === "search_public_knowledge" &&
    ctx.scenarioMode === "simulate_tool_failure" &&
    ctx.simulatedFailureRemaining > 0;

  if (cacheable && !bypassCacheForOutage) {
    const cached = ctx.cache.get(cacheKey);
    if (cached) {
      ctx.cacheHits += 1;
      return {
        toolName,
        ok: Boolean(cached.ok),
        cached: true,
        output: cached,
      };
    }
  }

  let outcome: { ok: boolean; output: Record<string, unknown> };

  switch (toolName) {
    case "search_public_knowledge":
      outcome = await handleSearchPublicKnowledge(rawArgs, ctx);
      break;
    case "inspect_public_url":
      outcome = await handleInspectPublicUrl(rawArgs, ctx);
      break;
    case "calculate_metrics":
      outcome = handleCalculateMetrics(rawArgs, ctx);
      break;
    case "create_action_plan":
      outcome = handleCreateActionPlan(rawArgs, ctx);
      break;
    default:
      outcome = {
        ok: false,
        output: {
          ok: false,
          errorCode: "UNKNOWN_TOOL",
          error: `Tool "${toolName}" is not registered.`,
        },
      };
  }

  if (cacheable && outcome.ok) {
    ctx.cache.set(cacheKey, outcome.output);
  }

  return {
    toolName,
    ok: outcome.ok,
    cached: false,
    output: outcome.output,
  };
}
