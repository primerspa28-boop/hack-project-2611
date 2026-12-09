# AegisOps — Autonomous Multi-Step AI Operations Agent

> **PromptWars · Challenge 1: Autonomous Systems ("Build an AI Agent That Gets Things Done")**
> Built with **Google Antigravity**, **Google Gemini API (`@google/genai` Function Calling)**, **Next.js (App Router)**, **TypeScript**, and **Zod**.

## Overview

**AegisOps** is an autonomous multi-step AI operator that decomposes complex objectives into structured execution plans, invokes real external and analytical tools via **Gemini Function Calling**, verifies outputs, and dynamically adapts mid-execution when upstream tools fail or operating constraints change.

### Autonomous Workflow Architecture

```text
User Goal + Constraints
         │
         ▼
   [1. PLANNING]  ──► Bounded Agent Loop (MAX_AGENT_STEPS = 8)
         │
         ▼
   [2. TOOL CALLS] ──► search_public_knowledge | inspect_public_url | calculate_metrics | create_action_plan
         │                     │
         │              (Per-run tool cache + Zod + SSRF + Safe Math Guards)
         ▼
   [3. OBSERVATION] ──► Error / Outage / Mid-Flight Constraint Shift?
         │                     │ YES
         │                     ▼
         │              [4. ADAPTATION] ──► Recalculate metrics & revise milestones
         │                     │
         ▼                     ▼
   [5. VERIFICATION & SYNTHESIS] ──► Validated JSON Brief + Action Plan Export
```

## Key Features Mapped to Engineering Quality

- **Autonomous Multi-Agent Execution & Adaptation (`src/lib/agent/orchestrator.ts`, `sandbox.ts`, `trace.ts`, `deliverable.ts`)**:
  - Multi-agent role trace (`Planner` → `ToolExecutor` → `CriticAdapter` → `Synthesizer`) with concurrent tool execution, bounded step guard (`MAX_AGENT_STEPS = 8`), and 25s turn timeout.
  - Built-in **Circumstance Shift Modes**: `Simulate Tool Outage` (recovers from upstream HTTP 503 failure via `ADAPTATION` reasoning), `Mid-Flight 40% Budget Cut` (dynamically recalculates targets and reprioritizes milestones), and one-click post-run **Re-Adapt Plan** constraint injection.
  - Transparent **Deterministic Sandbox Mode** (extracting numeric scale and public HTTPS URLs directly from user goals) with automatic failover when `GEMINI_API_KEY` is unavailable.
- **Security Hardening (`src/lib/agent/security.ts`, `next.config.ts`)**:
  - Server-side only `GEMINI_API_KEY` handling; `.env*` gitignored.
  - Strict **SSRF protection** (`validateSafeExternalUrl`) blocking `localhost`, cloud metadata (`169.254.169.254`), private IPv4/IPv6 ranges, obfuscated IP literals, embedded credentials, and unsafe redirects.
  - Pure recursive-descent arithmetic evaluator (`safeEvaluateExpression`) with zero `eval()` or `new Function()`.
  - Bounded sliding-window rate limiter (`429` with `Retry-After`) and hardened HTTP security headers.
- **Efficiency**:
  - Per-run deterministic tool call caching (`cacheHits` telemetry) and 5s `AbortController` / 32 KB response caps.
- **Accessibility (`src/components/`)**:
  - Skip-to-content link, semantic `<header>`, `<main>`, `<aside>`, `<footer>` landmarks, `aria-live="polite"` execution timeline, explicit form `<label>`s, high-contrast colors, keyboard navigation, and `prefers-reduced-motion` support.

## Quick Start (Local)

```bash
npm install
cp .env.example .env.local
# Add your Google AI Studio key to GEMINI_API_KEY in .env.local
npm run dev
```

## Testing & Quality Checks

All unit, integration, and UI accessibility tests run deterministically offline:

```bash
npm run lint
npm run typecheck
npm run test:coverage
npm run build
```

## Deployment

### Vercel
Import the repository, set `GEMINI_API_KEY` and `GEMINI_MODEL=gemini-2.5-flash` in Environment Variables, and deploy.

### Google Cloud Run
```bash
gcloud run deploy aegisops --source . --region asia-south1 --allow-unauthenticated \
  --set-env-vars GEMINI_API_KEY=YOUR_KEY,GEMINI_MODEL=gemini-2.5-flash
```
