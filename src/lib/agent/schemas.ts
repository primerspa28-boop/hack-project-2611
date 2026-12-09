import { z } from "zod";

/**
 * Supported execution scenarios demonstrating autonomous behavior and adaptation.
 */
export const ScenarioModeSchema = z.enum([
  "standard",
  "simulate_tool_failure",
  "mid_flight_budget_cut",
]);
export type ScenarioMode = z.infer<typeof ScenarioModeSchema>;

/**
 * Execution engine mode. "auto" prefers live Gemini when GEMINI_API_KEY is configured on server.
 */
export const ExecutionModeSchema = z.enum(["auto", "live", "sandbox"]);
export type ExecutionMode = z.infer<typeof ExecutionModeSchema>;

/**
 * Validated API payload for initiating an autonomous agent run.
 */
export const AgentRunRequestSchema = z.object({
  goal: z
    .string()
    .trim()
    .min(10, "Goal must be at least 10 characters long.")
    .max(1200, "Goal must not exceed 1200 characters."),
  scenarioMode: ScenarioModeSchema.default("standard"),
  constraints: z
    .array(z.string().trim().min(1).max(240))
    .max(10, "Maximum 10 constraints allowed.")
    .optional(),
  customConstraint: z
    .string()
    .trim()
    .max(400, "Custom constraint must not exceed 400 characters.")
    .optional(),
  executionMode: ExecutionModeSchema.default("auto"),
});
export type AgentRunRequest = z.infer<typeof AgentRunRequestSchema>;

/**
 * Distinct phases in the autonomous Plan -> Execute -> Observe -> Adapt -> Verify loop.
 */
export const TracePhaseSchema = z.enum([
  "PLANNING",
  "TOOL_CALL",
  "OBSERVATION",
  "ADAPTATION",
  "VERIFICATION",
  "SYNTHESIS",
  "ERROR",
]);
export type TracePhase = z.infer<typeof TracePhaseSchema>;

export const AgentRoleSchema = z.enum([
  "Planner",
  "ToolExecutor",
  "CriticAdapter",
  "Synthesizer",
]);
export type AgentRole = z.infer<typeof AgentRoleSchema>;

/**
 * A single immutable execution step emitted during an autonomous workflow.
 */
export const TraceStepSchema = z.object({
  id: z.string(),
  stepNumber: z.number().int().min(0),
  agentRole: AgentRoleSchema.default("Planner"),
  phase: TracePhaseSchema,
  title: z.string(),
  summary: z.string(),
  toolName: z.string().optional(),
  toolInput: z.record(z.string(), z.unknown()).optional(),
  toolOutput: z.unknown().optional(),
  cached: z.boolean().optional(),
  status: z.enum(["success", "warning", "error", "info"]),
  durationMs: z.number().nonnegative().optional(),
  timestamp: z.string(),
});
export type TraceStep = z.infer<typeof TraceStepSchema>;

export const PriorityLevelSchema = z.enum(["P0", "P1", "P2", "P3"]);
export type PriorityLevel = z.infer<typeof PriorityLevelSchema>;

export const RiskLevelSchema = z.enum(["low", "medium", "high", "critical"]);
export type RiskLevel = z.infer<typeof RiskLevelSchema>;

/**
 * Prioritized, dependency-aware action item produced by create_action_plan.
 */
export const ActionItemSchema = z.object({
  id: z.string(),
  title: z.string().min(1),
  priority: PriorityLevelSchema,
  owner: z.string().min(1),
  risk: RiskLevelSchema.default("medium"),
  dependsOn: z.array(z.string()).default([]),
  rationale: z.string().min(1),
});
export type ActionItem = z.infer<typeof ActionItemSchema>;

/**
 * Quantitative metric evaluated via the safe recursive-descent arithmetic parser.
 */
export const EvaluatedMetricSchema = z.object({
  label: z.string(),
  expression: z.string(),
  value: z.number(),
});
export type EvaluatedMetric = z.infer<typeof EvaluatedMetricSchema>;

/**
 * Adaptation record documenting recovery from tool outages or shifting constraints.
 */
export const AdaptationEntrySchema = z.object({
  stepNumber: z.number().int().min(0),
  trigger: z.string(),
  adjustment: z.string(),
  outcome: z.string(),
});
export type AdaptationEntry = z.infer<typeof AdaptationEntrySchema>;

/**
 * Final verification item ensuring all constraints and schemas are met.
 */
export const VerificationCheckSchema = z.object({
  check: z.string(),
  passed: z.boolean(),
  note: z.string(),
});
export type VerificationCheck = z.infer<typeof VerificationCheckSchema>;

/**
 * Complete deliverable returned after an autonomous workflow finishes.
 */
export const AgentDeliverableSchema = z.object({
  executiveSummary: z.string(),
  keyDecisions: z.array(z.string()),
  verifiedFacts: z.array(z.string()),
  metricsEvaluated: z.array(EvaluatedMetricSchema).default([]),
  actionItems: z.array(ActionItemSchema),
  adaptationLog: z.array(AdaptationEntrySchema),
  verificationChecklist: z.array(VerificationCheckSchema).default([]),
});
export type AgentDeliverable = z.infer<typeof AgentDeliverableSchema>;

/**
 * Full API response returned by POST /api/agent/run.
 */
export const AgentRunResponseSchema = z.object({
  runId: z.string(),
  goal: z.string(),
  scenarioMode: ScenarioModeSchema,
  requestedExecutionMode: ExecutionModeSchema,
  actualExecutionMode: z.enum(["live", "sandbox"]),
  fallbackReason: z.string().optional(),
  modelUsed: z.string(),
  status: z.enum(["COMPLETED", "COMPLETED_WITH_ADAPTATION", "FAILED"]),
  stepsExecuted: z.number().int().min(0),
  maxSteps: z.number().int().positive(),
  toolCallsCount: z.number().int().min(0),
  cacheHits: z.number().int().min(0),
  adaptationsCount: z.number().int().min(0),
  durationMs: z.number().nonnegative(),
  trace: z.array(TraceStepSchema),
  deliverable: AgentDeliverableSchema,
});
export type AgentRunResponse = z.infer<typeof AgentRunResponseSchema>;
