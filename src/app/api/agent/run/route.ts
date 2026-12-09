import { NextRequest, NextResponse } from "next/server";
import {
  ConfigurationError,
  runAutonomousAgent,
} from "@/lib/agent/orchestrator";
import { AgentRunRequestSchema } from "@/lib/agent/schemas";
import { checkRateLimit, sanitizeErrorMessage } from "@/lib/agent/security";

const MAX_BODY_BYTES = 16_384;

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
    return NextResponse.json(
      {
        error: "Rate limit exceeded. Please wait before launching another autonomous run.",
        retryAfterSeconds: limitStatus.retryAfterSeconds,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(limitStatus.retryAfterSeconds),
        },
      },
    );
  }

  const contentType = request.headers.get("content-type");
  if (contentType && !contentType.toLowerCase().includes("application/json")) {
    return NextResponse.json(
      { error: "Content-Type must be application/json." },
      { status: 415 },
    );
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return NextResponse.json(
      { error: "Unable to read request body." },
      { status: 400 },
    );
  }

  if (Buffer.byteLength(rawText, "utf8") > MAX_BODY_BYTES) {
    return NextResponse.json(
      { error: "Request payload exceeds 16 KB limit." },
      { status: 400 },
    );
  }

  let rawJson: unknown;
  try {
    rawJson = JSON.parse(rawText);
  } catch {
    return NextResponse.json(
      { error: "Request body must be valid JSON." },
      { status: 400 },
    );
  }

  const parsed = AgentRunRequestSchema.safeParse(rawJson);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed.",
        details: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 400 },
    );
  }

  try {
    const result = await runAutonomousAgent(parsed.data);
    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    if (err instanceof ConfigurationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return NextResponse.json(
      { error: `Autonomous execution failed: ${sanitizeErrorMessage(err)}` },
      { status: 500 },
    );
  }
}
