import { useEffect, useRef, useState } from "react";
import {
  Check,
  CheckSquare,
  Copy,
  Download,
  GitCommitHorizontal,
  RefreshCw,
} from "lucide-react";
import { formatRunResultAsMarkdown } from "@/lib/agent/formatters";
import type { AgentRunResponse, PriorityLevel } from "@/lib/agent/schemas";

interface DeliverablePanelProps {
  result: AgentRunResponse | null;
  isRunning?: boolean;
  onAdaptToNewConstraint?: (constraint: string) => void;
}

const PRIORITY_BADGE: Record<PriorityLevel, string> = {
  P0: "bg-rose-500/20 text-rose-200 ring-rose-400/40",
  P1: "bg-amber-500/20 text-amber-200 ring-amber-400/40",
  P2: "bg-sky-500/20 text-sky-200 ring-sky-400/40",
  P3: "bg-slate-500/20 text-slate-200 ring-slate-400/40",
};

/**
 * Renders the verified final brief, adaptation log, action milestones, and export controls.
 */
export function DeliverablePanel({
  result,
  isRunning = false,
  onAdaptToNewConstraint,
}: DeliverablePanelProps) {
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyMarkdown = async () => {
    if (!result || typeof navigator === "undefined" || !navigator.clipboard) return;
    try {
      const markdown = formatRunResultAsMarkdown(result);
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadJson = () => {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${result.runId}-aegisops.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <aside
      aria-labelledby="deliverable-heading"
      className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-lg"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="deliverable-heading" className="text-base font-semibold text-slate-50">
            3. Verified Deliverable
          </h2>
          <p className="text-xs text-slate-300">
            Structured executive brief, adaptations, metrics, and action items.
          </p>
        </div>

        {result && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="sr-only" role="status" aria-live="polite">
              {copied ? "Markdown brief copied to clipboard." : ""}
            </span>
            {onAdaptToNewConstraint && (
              <button
                type="button"
                disabled={isRunning}
                onClick={() =>
                  onAdaptToNewConstraint(
                    "Tighten SLA latency by 50% and enforce 40% lower operating budget",
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-500/15 px-2.5 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Re-Adapt Plan
              </button>
            )}
            <button
              type="button"
              onClick={handleCopyMarkdown}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {copied ? "Copied MD" : "Copy Brief"}
            </button>
            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export JSON
            </button>
          </div>
        )}
      </div>

      {!result ? (
        <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/60 p-6 text-center text-sm text-slate-300">
          Your executive summary, adaptation audit, computed metrics, and prioritized action plan will appear here after execution.
        </div>
      ) : (
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-sky-300">
              Executive Summary
            </h3>
            <p className="mt-1.5 text-sm text-slate-100">
              {result.deliverable.executiveSummary}
            </p>
          </div>

          {result.deliverable.adaptationLog.length > 0 && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-200">
                <GitCommitHorizontal className="h-4 w-4" aria-hidden="true" />
                Dynamic Adaptations ({result.deliverable.adaptationLog.length})
              </h3>
              <ul className="mt-2 space-y-2.5">
                {result.deliverable.adaptationLog.map((item, idx) => (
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
          )}

          {result.deliverable.metricsEvaluated.length > 0 && (
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
                Verified Quantitative Metrics
              </h3>
              <ul className="space-y-2">
                {result.deliverable.metricsEvaluated.map((metric, idx) => (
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
          )}

          {result.deliverable.keyDecisions.length > 0 && (
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
                Key Autonomous Decisions
              </h3>
              <ul className="space-y-1.5">
                {result.deliverable.keyDecisions.map((decision, idx) => (
                  <li
                    key={`decision-${idx}`}
                    className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200"
                  >
                    {decision}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
              Prioritized Action Plan ({result.deliverable.actionItems.length})
            </h3>
            <ul className="space-y-2.5">
              {result.deliverable.actionItems.map((item) => (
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
                    {item.dependsOn.length > 0
                      ? ` · Depends on: ${item.dependsOn.join(", ")}`
                      : ""}
                  </p>
                  <p className="mt-1 text-slate-400">Rationale: {item.rationale}</p>
                </li>
              ))}
            </ul>
          </div>

          {result.deliverable.verificationChecklist.length > 0 && (
            <div>
              <h3
                id="verification-heading"
                className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-300"
              >
                Verification Checklist
              </h3>
              <ul aria-labelledby="verification-heading" className="space-y-1.5">
                {result.deliverable.verificationChecklist.map((check, idx) => (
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
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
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
          )}
        </div>
      )}
    </aside>
  );
}
