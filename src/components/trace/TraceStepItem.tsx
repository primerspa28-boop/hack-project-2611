import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Eye,
  GitBranch,
  Layers,
  Wrench,
} from "lucide-react";
import type { AgentRunResponse, TracePhase } from "@/lib/agent/schemas";

const PHASE_STYLES: Record<
  TracePhase,
  { badgeClass: string; borderClass: string; label: string }
> = {
  PLANNING: {
    badgeClass: "bg-indigo-500/20 text-indigo-200 ring-indigo-400/40",
    borderClass: "border-indigo-500/30",
    label: "PLANNING",
  },
  TOOL_CALL: {
    badgeClass: "bg-sky-500/20 text-sky-200 ring-sky-400/40",
    borderClass: "border-sky-500/30",
    label: "TOOL CALL",
  },
  OBSERVATION: {
    badgeClass: "bg-slate-700/60 text-slate-100 ring-slate-500/40",
    borderClass: "border-slate-700",
    label: "OBSERVATION",
  },
  ADAPTATION: {
    badgeClass: "bg-amber-500/20 text-amber-200 ring-amber-400/50",
    borderClass: "border-amber-400/50",
    label: "ADAPTATION",
  },
  VERIFICATION: {
    badgeClass: "bg-teal-500/20 text-teal-200 ring-teal-400/40",
    borderClass: "border-teal-500/30",
    label: "VERIFICATION",
  },
  SYNTHESIS: {
    badgeClass: "bg-emerald-500/20 text-emerald-200 ring-emerald-400/40",
    borderClass: "border-emerald-500/30",
    label: "SYNTHESIS",
  },
  ERROR: {
    badgeClass: "bg-rose-500/20 text-rose-200 ring-rose-400/40",
    borderClass: "border-rose-500/40",
    label: "ERROR",
  },
};

function PhaseIcon({ phase }: { phase: TracePhase }) {
  switch (phase) {
    case "PLANNING":
      return <Compass className="h-4 w-4 text-indigo-300" aria-hidden="true" />;
    case "TOOL_CALL":
      return <Wrench className="h-4 w-4 text-sky-300" aria-hidden="true" />;
    case "OBSERVATION":
      return <Eye className="h-4 w-4 text-slate-300" aria-hidden="true" />;
    case "ADAPTATION":
      return <GitBranch className="h-4 w-4 text-amber-300" aria-hidden="true" />;
    case "VERIFICATION":
      return <CheckCircle2 className="h-4 w-4 text-teal-300" aria-hidden="true" />;
    case "SYNTHESIS":
      return <Layers className="h-4 w-4 text-emerald-300" aria-hidden="true" />;
    default:
      return <AlertTriangle className="h-4 w-4 text-rose-300" aria-hidden="true" />;
  }
}

/**
 * Renders run-level efficiency and adaptation telemetry cards.
 */
export function TraceMetricsGrid({ result }: { result: AgentRunResponse }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
      <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
        <dt className="text-xs text-slate-400">Engine</dt>
        <dd className="mt-0.5 text-sm font-semibold capitalize text-slate-100">
          {result.actualExecutionMode}
        </dd>
      </div>
      <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
        <dt className="text-xs text-slate-400">Trace Events</dt>
        <dd className="mt-0.5 text-sm font-semibold text-slate-100">{result.trace.length}</dd>
      </div>
      <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
        <dt className="text-xs text-slate-400">Tool Calls</dt>
        <dd className="mt-0.5 text-sm font-semibold text-slate-100">
          {result.toolCallsCount} (Cache: {result.cacheHits})
        </dd>
      </div>
      <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
        <dt className="text-xs text-slate-400">Adaptations</dt>
        <dd className="mt-0.5 text-sm font-semibold text-amber-300">
          {result.adaptationsCount}
        </dd>
      </div>
      <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
        <dt className="text-xs text-slate-400">Latency</dt>
        <dd className="mt-0.5 text-sm font-semibold text-slate-100">{result.durationMs} ms</dd>
      </div>
    </dl>
  );
}

/**
 * Renders an individual reasoning, tool call, observation, or adaptation step.
 */
export function TraceStepItem({ step }: { step: AgentRunResponse["trace"][number] }) {
  const style = PHASE_STYLES[step.phase];
  const hasPayload = Boolean(step.toolInput || step.toolOutput !== undefined);
  return (
    <li className={`rounded-xl border ${style.borderClass} bg-slate-950 p-4`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <PhaseIcon phase={step.phase} />
          <span
            className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ${style.badgeClass}`}
          >
            {step.stepNumber}. {style.label}
          </span>
          <span className="inline-flex items-center rounded-md bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-200">
            {step.agentRole}
          </span>
          <h3 className="text-sm font-semibold text-slate-100">{step.title}</h3>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          {step.cached && (
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-medium text-emerald-300">
              Cached
            </span>
          )}
          <span>{step.durationMs ?? 0} ms</span>
        </div>
      </div>

      <p className="mt-2 text-sm text-slate-200">{step.summary}</p>

      {hasPayload && (
        <details className="mt-3 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2">
          <summary className="cursor-pointer rounded text-xs font-medium text-sky-300 hover:text-sky-200 focus-visible:outline-2 focus-visible:outline-sky-400">
            Inspect {step.toolName ?? "tool"} payload
          </summary>
          <pre className="mt-2 overflow-x-auto text-xs text-slate-200">
            {JSON.stringify(
              {
                ...(step.toolInput ? { input: step.toolInput } : {}),
                ...(step.toolOutput !== undefined ? { output: step.toolOutput } : {}),
              },
              null,
              2,
            )}
          </pre>
        </details>
      )}
    </li>
  );
}
