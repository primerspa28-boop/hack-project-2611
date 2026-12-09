import { Type, type FunctionDeclaration } from "@google/genai";

/**
 * Gemini Function Calling declarations exposed to the autonomous orchestrator.
 */
export const TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "search_public_knowledge",
    description:
      "Search public encyclopedic and technical knowledge via Wikipedia REST search to gather factual background on technologies, standards, or concepts.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: "Concise search query (2 to 80 characters).",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "inspect_public_url",
    description:
      "Fetch and extract clean plain-text summary from a public HTTPS webpage with SSRF validation and byte caps.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        url: {
          type: Type.STRING,
          description: "Public HTTPS URL to inspect.",
        },
      },
      required: ["url"],
    },
  },
  {
    name: "calculate_metrics",
    description:
      "Safely evaluate quantitative arithmetic expressions (budgets, capacities, percentages, cost reductions, latency targets).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        label: {
          type: Type.STRING,
          description: "Human-readable name of the metric being computed.",
        },
        expression: {
          type: Type.STRING,
          description: "Arithmetic expression using numbers and + - * / % ( ).",
        },
      },
      required: ["label", "expression"],
    },
  },
  {
    name: "create_action_plan",
    description:
      "Register a structured, prioritized, dependency-aware action plan with risk ratings and rationale.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        objective: {
          type: Type.STRING,
          description: "Summary objective for this plan.",
        },
        milestones: {
          type: Type.ARRAY,
          description: "Ordered list of actionable milestones.",
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              title: { type: Type.STRING },
              priority: { type: Type.STRING, enum: ["P0", "P1", "P2", "P3"] },
              owner: { type: Type.STRING },
              risk: { type: Type.STRING, enum: ["low", "medium", "high", "critical"] },
              dependsOn: { type: Type.ARRAY, items: { type: Type.STRING } },
              rationale: { type: Type.STRING },
            },
            required: ["id", "title", "priority", "owner", "risk", "rationale"],
          },
        },
      },
      required: ["objective", "milestones"],
    },
  },
];
