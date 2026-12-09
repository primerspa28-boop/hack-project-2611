"use client";

import { useEffect, useState } from "react";
import { AlertCircle } from "lucide-react";
import {
  AgentRunResponseSchema,
  type AgentRunResponse,
  type ExecutionMode,
  type ScenarioMode,
} from "@/lib/agent/schemas";
import { DeliverablePanel } from "./DeliverablePanel";
import { GOAL_PRESETS, GoalComposer, type GoalPreset } from "./GoalComposer";
import { HeaderBar } from "./HeaderBar";
import { TraceTimeline } from "./TraceTimeline";

/**
 * Interactive root workspace coordinating goal submission, trace observation, and deliverable export.
 */
export function AegisOpsDashboard() {
  const defaultPreset = GOAL_PRESETS[0];
  const [goal, setGoal] = useState(defaultPreset.goal);
  const [scenarioMode, setScenarioMode] = useState<ScenarioMode>(
    defaultPreset.scenarioMode,
  );
  const [executionMode, setExecutionMode] = useState<ExecutionMode>("auto");
  const [customConstraint, setCustomConstraint] = useState("");
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [activeModel, setActiveModel] = useState("gemini-2.5-flash");
  const [isRunning, setIsRunning] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<AgentRunResponse | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/health")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { geminiConfigured?: boolean; model?: string } | null) => {
        if (!active || !data) return;
        setGeminiConfigured(Boolean(data.geminiConfigured));
        if (data.model) setActiveModel(data.model);
      })
      .catch(() => {
        if (active) setGeminiConfigured(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSelectPreset = (preset: GoalPreset) => {
    setGoal(preset.goal);
    setScenarioMode(preset.scenarioMode);
    setErrorMessage(null);
  };

  const handleReset = () => {
    setGoal(defaultPreset.goal);
    setScenarioMode(defaultPreset.scenarioMode);
    setExecutionMode("auto");
    setCustomConstraint("");
    setErrorMessage(null);
    setResult(null);
  };

  const executeWorkflow = async (payload: {
    goalText: string;
    scenario: ScenarioMode;
    engine: ExecutionMode;
    constraintText: string;
  }) => {
    setIsRunning(true);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/agent/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          goal: payload.goalText,
          scenarioMode: payload.scenario,
          executionMode: payload.engine,
          ...(payload.constraintText.trim()
            ? { customConstraint: payload.constraintText.trim() }
            : {}),
        }),
      });

      const rawData: unknown = await response.json();
      if (!response.ok) {
        const errorText =
          rawData &&
          typeof rawData === "object" &&
          "error" in rawData &&
          typeof rawData.error === "string"
            ? rawData.error
            : `Request failed with HTTP ${response.status}.`;
        setErrorMessage(errorText);
        return;
      }

      const parsed = AgentRunResponseSchema.safeParse(rawData);
      if (!parsed.success) {
        setErrorMessage("Received an invalid response payload from agent endpoint.");
        return;
      }

      setResult(parsed.data);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Network error while running agent.",
      );
    } finally {
      setIsRunning(false);
    }
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await executeWorkflow({
      goalText: goal,
      scenario: scenarioMode,
      engine: executionMode,
      constraintText: customConstraint,
    });
  };

  const handleAdaptToNewConstraint = async (newConstraint: string) => {
    setScenarioMode("mid_flight_budget_cut");
    setCustomConstraint(newConstraint);
    await executeWorkflow({
      goalText: goal,
      scenario: "mid_flight_budget_cut",
      engine: executionMode,
      constraintText: newConstraint,
    });
  };

  return (
    <div className="flex min-h-screen flex-col">
      <HeaderBar geminiConfigured={geminiConfigured} activeModel={activeModel} />

      <div className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12 lg:px-8">
        <main
          id="main-content"
          tabIndex={-1}
          className="space-y-6 focus:outline-none lg:col-span-7"
        >
          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-500/50 bg-rose-500/15 p-4 text-sm text-rose-100"
            >
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" aria-hidden="true" />
              <div>
                <p className="font-semibold">Execution Error</p>
                <p className="text-rose-200">{errorMessage}</p>
              </div>
            </div>
          )}

          <GoalComposer
            goal={goal}
            scenarioMode={scenarioMode}
            executionMode={executionMode}
            customConstraint={customConstraint}
            isRunning={isRunning}
            onGoalChange={setGoal}
            onScenarioChange={setScenarioMode}
            onExecutionModeChange={setExecutionMode}
            onCustomConstraintChange={setCustomConstraint}
            onSelectPreset={handleSelectPreset}
            onSubmit={handleSubmit}
            onReset={handleReset}
          />

          <TraceTimeline result={result} isRunning={isRunning} />
        </main>

        <div className="lg:col-span-5">
          <DeliverablePanel
            result={result}
            isRunning={isRunning}
            onAdaptToNewConstraint={handleAdaptToNewConstraint}
          />
        </div>
      </div>

      <footer className="border-t border-slate-800 bg-slate-950/90 py-4 text-center text-xs text-slate-400">
        AegisOps · Built with Google Antigravity &amp; Gemini Function Calling for PromptWars Challenge 1
      </footer>
    </div>
  );
}
