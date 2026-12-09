import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, RefreshCw } from "lucide-react";
import { formatRunResultAsMarkdown } from "@/lib/agent/formatters";
import type { AgentRunResponse } from "@/lib/agent/schemas";
import {
  ActionPlanSection,
  AdaptationLogSection,
  MetricsSection,
  VerificationChecklistSection,
} from "./deliverable/DeliverableSections";

interface DeliverablePanelProps {
  result: AgentRunResponse | null;
  isRunning?: boolean;
  onAdaptToNewConstraint?: (constraint: string) => void;
}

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

          <AdaptationLogSection entries={result.deliverable.adaptationLog} />
          <MetricsSection metrics={result.deliverable.metricsEvaluated} />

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

          <ActionPlanSection items={result.deliverable.actionItems} />
          <VerificationChecklistSection checks={result.deliverable.verificationChecklist} />
        </div>
      )}
    </aside>
  );
}
