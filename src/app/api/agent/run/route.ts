import { NextRequest, NextResponse } from "next/server";
import {
  ConfigurationError,
  runAutonomousAgent,
} from "@/lib/agent/orchestrator";
import { AgentRunRequestSchema } from "@/lib/agent/schemas";
import { checkRateLimit, sanitizeErrorMessage } from "@/lib/agent/security";

const MAX_BODY_BYTES = 16_384;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

function jsonError(
  body: Record<string, unknown>,
  status: number,
  extraHeaders?: Record<string, string>,
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { ...NO_STORE_HEADERS, ...extraHeaders },
  });
}

function getClientIdentifier(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const firstIp = forwarded.split(",")[0]?.trim();
    if (firstIp) return firstIp;
  }
  return request.headers.get("x-real-ip")?.trim() || "local-client";
}

/**
 * Executes an autonomous multi-step agent workflow from a validated client payload.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const clientId = getClientIdentifier(request);
  const limitStatus = checkRateLimit(clientId, { maxRequests: 15, windowMs: 60_000 });

  if (!limitStatus.allowed) {
    return jsonError(
      {
        error: "Rate limit exceeded. Please wait before launching another autonomous run.",
        retryAfterSeconds: limitStatus.retryAfterSeconds,
      },
      429,
      { "Retry-After": String(limitStatus.retryAfterSeconds) },
    );
  }

  const contentType = request.headers.get("content-type");
  if (contentType && !contentType.toLowerCase().includes("application/json")) {
    return jsonError({ error: "Content-Type must be application/json." }, 415);
  }

  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return jsonError({ error: "Request payload exceeds 16 KB limit." }, 413);
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return jsonError({ error: "Unable to read request body." }, 400);
  }

  if (Buffer.byteLength(rawText, "utf8") > MAX_BODY_BYTES) {
    return jsonError({ error: "Request payload exceeds 16 KB limit." }, 413);
  }

  let rawJson: unknown;
  try {
    rawJson = JSON.parse(rawText);
  } catch {
    return jsonError({ error: "Request body must be valid JSON." }, 400);
  }

  const parsed = AgentRunRequestSchema.safeParse(rawJson);
  if (!parsed.success) {
    return jsonError(
      {
        error: "Validation failed.",
        details: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      400,
    );
  }

  try {
    const result = await runAutonomousAgent(parsed.data);
    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof ConfigurationError) {
      return jsonError({ error: err.message }, 400);
    }
    return jsonError(
      { error: `Autonomous execution failed: ${sanitizeErrorMessage(err)}` },
      500,
    );
  }
}
