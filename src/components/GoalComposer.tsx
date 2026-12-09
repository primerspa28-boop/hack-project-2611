import { Play, RotateCcw, Sparkles } from "lucide-react";
import {
  ExecutionModeSchema,
  ScenarioModeSchema,
  type ExecutionMode,
  type ScenarioMode,
} from "@/lib/agent/schemas";

export interface GoalPreset {
  id: string;
  label: string;
  goal: string;
  scenarioMode: ScenarioMode;
}

export const GOAL_PRESETS: readonly [GoalPreset, ...GoalPreset[]] = [
  {
    id: "cloud-cost",
    label: "Cloud Architecture & Budget Shift",
    goal: "Research serverless deployment trade-offs between Cloud Run and Vercel, calculate projected monthly infrastructure budget for 12000 baseline units, and produce a production rollout plan.",
    scenarioMode: "mid_flight_budget_cut",
  },
  {
    id: "outage-recovery",
    label: "Resilient Research (Tool Outage)",
    goal: "Investigate autonomous AI agent safety controls including SSRF protection and bounded execution loops, quantify guardrail overhead, and build an engineering action plan.",
    scenarioMode: "simulate_tool_failure",
  },
  {
    id: "launch-readiness",
    label: "Nominal Launch Readiness Plan",
    goal: "Evaluate automated testing coverage strategies for TypeScript web applications, calculate regression budget allocation, and create a prioritized launch checklist.",
    scenarioMode: "standard",
  },
];

interface GoalComposerProps {
  goal: string;
  scenarioMode: ScenarioMode;
  executionMode: ExecutionMode;
  customConstraint: string;
  isRunning: boolean;
  onGoalChange: (value: string) => void;
  onScenarioChange: (value: ScenarioMode) => void;
  onExecutionModeChange: (value: ExecutionMode) => void;
  onCustomConstraintChange: (value: string) => void;
  onSelectPreset: (preset: GoalPreset) => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  onReset: () => void;
}

/**
 * Accessible form allowing users to specify objectives, presets, and mid-flight adaptation tests.
 */
export function GoalComposer({
  goal,
  scenarioMode,
  executionMode,
  customConstraint,
  isRunning,
  onGoalChange,
  onScenarioChange,
  onExecutionModeChange,
  onCustomConstraintChange,
  onSelectPreset,
  onSubmit,
  onReset,
}: GoalComposerProps) {
  return (
    <section
      aria-labelledby="composer-heading"
      className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-lg"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="composer-heading" className="text-base font-semibold text-slate-50">
            1. Define Autonomous Objective
          </h2>
          <p className="text-xs text-slate-300">
            Select a preset or describe any multi-step task with optional circumstance shifts.
          </p>
        </div>
        <button
          type="button"
          onClick={onReset}
          disabled={isRunning}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Reset
        </button>
      </div>

      <fieldset className="mb-4">
        <legend className="mb-2 text-xs font-medium text-slate-300">
          Quick Challenge 1 Scenarios
        </legend>
        <div className="flex flex-wrap gap-2">
          {GOAL_PRESETS.map((preset) => {
            const selected = goal.trim() === preset.goal && scenarioMode === preset.scenarioMode;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={selected}
                disabled={isRunning}
                onClick={() => onSelectPreset(preset)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                  selected
                    ? "border-sky-400 bg-sky-500/20 text-sky-200"
                    : "border-slate-700 bg-slate-950 text-slate-200 hover:border-slate-500 hover:bg-slate-800"
                } disabled:cursor-not-allowed disabled:opacity-50`}
              >
                <Sparkles className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                {preset.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="agent-goal" className="text-sm font-medium text-slate-100">
              Agent Goal <span className="text-rose-400" aria-hidden="true">*</span>
            </label>
            <span className="text-xs text-slate-300" aria-live="off">
              {goal.length}/1200 chars
            </span>
          </div>
          <textarea
            id="agent-goal"
            name="goal"
            required
            aria-required="true"
            minLength={10}
            maxLength={1200}
            rows={3}
            value={goal}
            aria-describedby="goal-hint"
            aria-invalid={goal.trim().length > 0 && goal.trim().length < 10}
            onChange={(e) => onGoalChange(e.target.value)}
            placeholder="Describe a multi-step objective requiring research, calculations, and planning..."
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-50 placeholder:text-slate-400 focus:border-sky-400"
          />
          <p id="goal-hint" aria-live="polite" className="mt-1 text-xs text-slate-300">
            {goal.trim().length < 10
              ? "Enter at least 10 characters to launch an autonomous multi-step run."
              : "Tip: include numbers or a public https:// URL to watch live tool execution."}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label
              htmlFor="scenario-mode"
              className="mb-1.5 block text-sm font-medium text-slate-100"
            >
              Circumstance Shift / Resilience Mode
            </label>
            <select
              id="scenario-mode"
              name="scenarioMode"
              value={scenarioMode}
              onChange={(e) => {
                const parsed = ScenarioModeSchema.safeParse(e.target.value);
                if (parsed.success) onScenarioChange(parsed.data);
              }}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-50 focus:border-sky-400"
            >
              <option value="standard">Standard Nominal Execution</option>
              <option value="simulate_tool_failure">
                Simulate Tool Outage (Auto-Recovery)
              </option>
              <option value="mid_flight_budget_cut">
                Mid-Flight 40% Budget Cut &amp; Compression
              </option>
            </select>
          </div>

          <div>
            <label
              htmlFor="execution-mode"
              className="mb-1.5 block text-sm font-medium text-slate-100"
            >
              Execution Engine
            </label>
            <select
              id="execution-mode"
              name="executionMode"
              value={executionMode}
              onChange={(e) => {
                const parsed = ExecutionModeSchema.safeParse(e.target.value);
                if (parsed.success) onExecutionModeChange(parsed.data);
              }}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-50 focus:border-sky-400"
            >
              <option value="auto">Auto (Live Gemini if configured, else Sandbox)</option>
              <option value="live">Live Gemini Function Calling</option>
              <option value="sandbox">Deterministic Sandbox Engine</option>
            </select>
          </div>
        </div>

        <div>
          <label
            htmlFor="custom-constraint"
            className="mb-1.5 block text-sm font-medium text-slate-100"
          >
            Optional Mid-Flight Constraint Injection
          </label>
          <input
            id="custom-constraint"
            name="customConstraint"
            type="text"
            maxLength={400}
            value={customConstraint}
            onChange={(e) => onCustomConstraintChange(e.target.value)}
            placeholder="e.g., Must enforce zero-downtime deployment and keep repo under 10 MB"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-slate-50 placeholder:text-slate-400 focus:border-sky-400"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-xs text-slate-300">
            Guarded by Zod validation, SSRF blocks, safe expression parser, and 8-step loop cap.
          </p>
          <button
            type="submit"
            disabled={isRunning || goal.trim().length < 10}
            aria-busy={isRunning}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-400 px-5 py-2.5 text-sm font-semibold text-slate-950 shadow transition hover:bg-sky-300 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            {isRunning ? "Running Autonomous Loop..." : "Launch Autonomous Run"}
          </button>
        </div>
      </form>
    </section>
  );
}
