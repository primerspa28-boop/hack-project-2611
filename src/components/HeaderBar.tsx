import { Cpu, ShieldCheck } from "lucide-react";

interface HeaderBarProps {
  geminiConfigured: boolean | null;
  activeModel: string;
}

/**
 * Top banner displaying application identity, Challenge 1 theme badge, and live readiness status.
 */
export function HeaderBar({ geminiConfigured, activeModel }: HeaderBarProps) {
  const statusLabel =
    geminiConfigured === null
      ? "Checking backend status..."
      : geminiConfigured
        ? `Live Gemini Ready (${activeModel})`
        : "Sandbox Engine Ready (Add GEMINI_API_KEY for Live API)";

  return (
    <header className="border-b border-slate-800 bg-slate-950/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <div
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400 ring-1 ring-sky-400/30"
            aria-hidden="true"
          >
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight text-slate-50">
                AegisOps
              </h1>
              <span className="inline-flex items-center rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-xs font-medium text-indigo-300 ring-1 ring-indigo-400/30">
                Challenge 1 · Autonomous Systems
              </span>
            </div>
            <p className="text-xs text-slate-300">
              Multi-step autonomous planner, guarded tool executor, and adaptive runtime
            </p>
          </div>
        </div>

        <div
          role="status"
          aria-live="polite"
          className="inline-flex items-center gap-2 rounded-full border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200"
        >
          <ShieldCheck
            className={`h-4 w-4 ${
              geminiConfigured ? "text-emerald-400" : "text-amber-300"
            }`}
            aria-hidden="true"
          />
          <span>{statusLabel}</span>
        </div>
      </div>
    </header>
  );
}
