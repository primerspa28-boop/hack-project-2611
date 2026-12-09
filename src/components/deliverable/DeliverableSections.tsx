import { CheckSquare, GitCommitHorizontal } from "lucide-react";
import type { AgentRunResponse, PriorityLevel } from "@/lib/agent/schemas";

const PRIORITY_BADGE: Record<PriorityLevel, string> = {
  P0: "bg-rose-500/20 text-rose-200 ring-rose-400/40",
  P1: "bg-amber-500/20 text-amber-200 ring-amber-400/40",
  P2: "bg-sky-500/20 text-sky-200 ring-sky-400/40",
  P3: "bg-slate-500/20 text-slate-200 ring-slate-400/40",
};

/**
 * Displays runtime adaptation records triggered by tool failures or shifting constraints.
 */
export function AdaptationLogSection({
  entries,
}: {
  entries: AgentRunResponse["deliverable"]["adaptationLog"];
}) {
  if (entries.length === 0) return null;
  return (
    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
      <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-200">
        <GitCommitHorizontal className="h-4 w-4" aria-hidden="true" />
        Dynamic Adaptations ({entries.length})
      </h3>
      <ul className="mt-2 space-y-2.5">
        {entries.map((item, idx) => (
          <li key={`${item.trigger}-${idx}`} className="text-xs text-slate-100">
            <p className="font-semibold text-amber-200">
              Step {item.stepNumber} · Trigger: {item.trigger}
            </p>
            <p className="text-slate-200">Adjustment: {item.adjustment}</p>
            <p className="text-emerald-200">Outcome: {item.outcome}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Lists quantitative expressions verified via the safe arithmetic parser.
 */
export function MetricsSection({
  metrics,
}: {
  metrics: AgentRunResponse["deliverable"]["metricsEvaluated"];
}) {
  if (metrics.length === 0) return null;
  return (
    <div>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
        Verified Quantitative Metrics
      </h3>
      <ul className="space-y-2">
        {metrics.map((metric, idx) => (
          <li
            key={`${metric.label}-${idx}`}
            className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-xs"
          >
            <div>
              <p className="font-medium text-slate-100">{metric.label}</p>
              <code className="text-slate-400">{metric.expression}</code>
            </div>
            <span className="rounded-md bg-sky-500/15 px-2.5 py-1 text-sm font-bold text-sky-300">
              {metric.value}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Renders the prioritized, dependency-aware action plan.
 */
export function ActionPlanSection({
  items,
}: {
  items: AgentRunResponse["deliverable"]["actionItems"];
}) {
  return (
    <div>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
        Prioritized Action Plan ({items.length})
      </h3>
      <ul className="space-y-2.5">
        {items.map((item) => (
          <li
            key={item.id}
            className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-100">
                {item.id}: {item.title}
              </span>
              <span
                className={`rounded-md px-2 py-0.5 font-semibold ring-1 ${PRIORITY_BADGE[item.priority]}`}
              >
                {item.priority}
              </span>
            </div>
            <p className="mt-1 text-slate-300">
              Owner: <span className="text-slate-100">{item.owner}</span> · Risk:{" "}
              <span className="capitalize text-slate-100">{item.risk}</span>
              {item.dependsOn.length > 0 ? ` · Depends on: ${item.dependsOn.join(", ")}` : ""}
            </p>
            <p className="mt-1 text-slate-400">Rationale: {item.rationale}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Displays final automated verification pass/fail checks.
 */
export function VerificationChecklistSection({
  checks,
}: {
  checks: AgentRunResponse["deliverable"]["verificationChecklist"];
}) {
  if (checks.length === 0) return null;
  return (
    <div>
      <h3
        id="verification-heading"
        className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-300"
      >
        Verification Checklist
      </h3>
      <ul aria-labelledby="verification-heading" className="space-y-1.5">
        {checks.map((check, idx) => (
          <li
            key={`${check.check}-${idx}`}
            className="flex items-start gap-2 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs"
          >
            <CheckSquare
              className={`mt-0.5 h-4 w-4 shrink-0 ${
                check.passed ? "text-emerald-400" : "text-rose-400"
              }`}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium text-slate-100">{check.check}</p>
                <span
                  className={`rounded px-1.5 py-0.5 text-xs font-semibold uppercase ${
                    check.passed
                      ? "bg-emerald-500/15 text-emerald-200"
                      : "bg-rose-500/15 text-rose-200"
                  }`}
                >
                  {check.passed ? "Pass" : "Fail"}
                </span>
              </div>
              <p className="text-slate-300">{check.note}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
