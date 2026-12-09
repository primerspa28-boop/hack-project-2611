import { NextResponse } from "next/server";

/**
 * Public readiness check reporting server status without exposing secrets.
 */
export async function GET(): Promise<NextResponse> {
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";

  return NextResponse.json(
    {
      status: "ok",
      geminiConfigured,
      model,
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
