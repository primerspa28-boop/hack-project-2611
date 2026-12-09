import type { AgentRunResponse } from "@/lib/agent/schemas";
import { TraceMetricsGrid, TraceStepItem } from "./trace/TraceStepItem";

interface TraceTimelineProps {
  result: AgentRunResponse | null;
  isRunning: boolean;
}

/**
 * Displays autonomous execution steps and efficiency telemetry in an accessible live region.
 */
export function TraceTimeline({ result, isRunning }: TraceTimelineProps) {
  return (
    <section
      aria-labelledby="trace-heading"
      className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-lg"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="trace-heading" className="text-base font-semibold text-slate-50">
            2. Autonomous Execution Trace
          </h2>
          <p className="text-xs text-slate-300">
            Inspect every reasoning turn, tool invocation, observation, and runtime adaptation.
          </p>
        </div>

        {result && (
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${
              result.status === "COMPLETED_WITH_ADAPTATION"
                ? "bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/40"
                : "bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/40"
            }`}
          >
            {result.status === "COMPLETED_WITH_ADAPTATION"
              ? "Completed with Adaptation"
              : "Completed"}
          </span>
        )}
      </div>

      <div className="space-y-4">
        <div aria-live="polite" aria-atomic="true" className="sr-only">
          {isRunning
            ? "Executing multi-step planning, guarded tool calls, and constraint checks."
            : result
              ? `Execution finished (${result.trace.length} trace events).`
              : ""}
        </div>

        {isRunning && (
          <div
            role="status"
            className="rounded-xl border border-sky-500/40 bg-sky-500/10 p-4 text-sm text-sky-200"
          >
            Executing multi-step planning, guarded tool calls, and constraint checks...
          </div>
        )}

        {!isRunning && !result && (
          <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/60 p-6 text-center text-sm text-slate-300">
            Select a scenario or enter an objective above and click{" "}
            <strong className="text-slate-100">Launch Autonomous Run</strong> to trace the agent loop.
          </div>
        )}

        {result && (
          <>
            <TraceMetricsGrid result={result} />

            {result.fallbackReason && (
              <p className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-300">
                <strong className="text-slate-100">Runtime Notice:</strong>{" "}
                {result.fallbackReason}
              </p>
            )}

            <ol aria-label="Autonomous agent execution steps" className="space-y-3">
              {result.trace.map((step) => (
                <TraceStepItem key={step.id} step={step} />
              ))}
            </ol>
          </>
        )}
      </div>
    </section>
  );
}
