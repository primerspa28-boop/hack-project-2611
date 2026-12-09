# AegisOps — Autonomous Multi-Step AI Operations Agent

> **PromptWars · Challenge 1: Autonomous Systems ("Build an AI Agent That Gets Things Done")**
> Built with **Google Antigravity**, **Google Gemini API (`@google/genai` Function Calling)**, **Next.js (App Router)**, **TypeScript**, and **Zod**.

---

## Chosen Challenge Vertical

- **Vertical:** **Challenge 1 · Autonomous Systems — Build an AI Agent That Gets Things Done**
- **Objective:** Build an AI-powered autonomous operator that independently decomposes user goals into multi-step plans, invokes guarded external and analytical tools, verifies outputs, makes context-driven decisions, and adapts dynamically when circumstances or constraints change mid-execution.

---

## Approach & Decision Logic

Instead of wrapping a single LLM chat prompt, **AegisOps** implements an explicit multi-agent state machine across four specialized roles:

1. **`Planner`**: Decomposes the user's goal and initial constraints into sequential tool-grounded discovery, modeling, and milestone registration phases (bounded by `MAX_AGENT_STEPS = 8`).
2. **`ToolExecutor`**: Dispatches validated tool invocations (`search_public_knowledge`, `inspect_public_url`, `calculate_metrics`, `create_action_plan`) concurrently via Gemini Function Calling, backed by per-run deduplication caching (`cacheHits`).
3. **`CriticAdapter`**: Monitors tool observations and runtime events. Whenever a tool returns an error (such as an upstream HTTP 503 outage) or a mid-flight constraint changes (such as a 40% budget cut or custom SLA injection), `CriticAdapter` logs an `ADAPTATION` decision trace, prevents blind retries, and redirects the planner to recalculate targets and reprioritize milestones.
4. **`Synthesizer`**: Validates the collected metrics, verified facts, decisions, adaptation log, and dependency-ordered `P0`–`P3` action plan against strict Zod contracts (`AgentDeliverableSchema`) before presenting exportable Markdown and JSON briefs.

### Engineering & Security Controls

- **Security (`src/lib/agent/security.ts`, `next.config.ts`)**:
  - Server-side only `GEMINI_API_KEY` handling; `.env*` gitignored; upstream error strings scrubbed via `sanitizeErrorMessage`.
  - Strict **SSRF guard** (`validateSafeExternalUrl`) allowing HTTPS on port 443 only while blocking `localhost`, cloud metadata (`169.254.169.254`), private IPv4/IPv6 ranges, obfuscated numeric IPs, embedded credentials, and unsafe HTTP redirects (max 2 hops).
  - Pure recursive-descent arithmetic evaluator (`safeEvaluateExpression`) supporting `+`, `-`, `*`, `/`, `%`, and parentheses with zero `eval()` or `new Function()`.
  - Bounded LRU sliding-window rate limiter (`15 req / 60s` returning HTTP `429` + `Retry-After`), 16 KB body limit, and hardened HTTP headers (`CSP`, `HSTS`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`).
- **Efficiency**: Concurrent per-turn tool calls, deterministic per-run tool cache, 5s `AbortController` fetch timeout, 32 KB streaming response cap, and 25s Gemini turn timeout.
- **Accessibility (`src/components/`)**: Skip-to-content link, semantic `<header>`, `<main>`, `<aside>`, `<footer>` landmarks, strict `h1 → h2 → h3` heading order, explicit `<label>`s, `aria-live="polite"` execution timeline & clipboard status, `aria-invalid` + `aria-describedby` hints, `role="alert"` banners, keyboard-accessible `<details>` payloads, and `prefers-reduced-motion` support.

---

## How the Solution Works

```text
User Goal + Scenario Mode + Optional Mid-Flight Constraints
         │
         ▼
   [POST /api/agent/run] ──► Rate Limiter + 16 KB Cap + Zod Validation
         │
         ▼
   [1. PLANNING · Planner] ──► Bounded Multi-Step Loop (MAX_AGENT_STEPS = 8)
         │
         ▼
   [2. TOOL CALLS · ToolExecutor] ──► Concurrent Function Calling + Cache
         │   ├─ search_public_knowledge (Wikipedia REST API)
         │   ├─ inspect_public_url (SSRF-guarded public HTTPS reader)
         │   ├─ calculate_metrics (Safe recursive-descent math parser)
         │   └─ create_action_plan (Dependency & risk-rated milestones)
         │
         ▼
   [3. OBSERVATION & ADAPTATION · CriticAdapter]
         │   └─ Detects tool errors OR mid-flight constraint/budget shifts
         │      ──► Emits ADAPTATION trace + recalculates + revises plan
         ▼
   [4. VERIFICATION & SYNTHESIS · Synthesizer]
         │
         ▼
   [UI TraceTimeline + DeliverablePanel] ──► Copy Markdown / Export JSON / Re-Adapt Plan
```

- **Live Mode (`executionMode: "live"` or `"auto"` with `GEMINI_API_KEY`)**: Uses `@google/genai` (`gemini-2.5-flash` by default) with native `FunctionDeclaration` tool calling.
- **Resilient Auto Failover & Sandbox Engine (`src/lib/agent/sandbox.ts`)**: In `"auto"` mode, if `GEMINI_API_KEY` is unconfigured or a live call fails transiently, AegisOps transparently fails over to its deterministic multi-agent sandbox engine—dynamically extracting numeric scale and HTTPS URLs from the user's goal while executing the same guarded tools and adaptation logic.

---

## Assumptions Made

1. **Credentials & Environment**: Live Gemini inference requires a valid server-side `GEMINI_API_KEY` (via `.env.local` locally or platform environment variables on Vercel / Google Cloud Run). For safe offline testing and public evaluation resilience, `"auto"` mode fails over to the deterministic sandbox engine rather than blocking the UI.
2. **Ephemeral Stateless Execution**: Runs execute statelessly per request without an external database so deployment stays zero-config across serverless platforms (Vercel, Cloud Run, Netlify). Users persist outputs via Markdown clipboard copy or JSON download.
3. **External Network Safety**: Only public `https://` URLs on standard port `443` are permitted for `inspect_public_url`, with responses capped at 32 KB and 5 seconds so untrusted remote servers cannot exhaust memory or probe internal networks.
4. **Bounded Compute & Rate Protection**: Agent execution is capped at `MAX_AGENT_STEPS = 8` turns and `25s` per Gemini turn, protected by a per-IP sliding-window limit of `15` requests/minute.
5. **Single-Branch & Size Compliance**: All source, tests, and configuration live on a single `main` branch under `400 KB` tracked size (`< 10 MB` limit), with dependencies, build caches, and `.env*` secrets excluded via `.gitignore`.

---

## Quick Start (Local)

```bash
npm install
cp .env.example .env.local
# Add your Google AI Studio key to GEMINI_API_KEY in .env.local
npm run dev
```

## Testing & Verification

All **7 test suites (47 tests)** run deterministically offline with **100% statement, line, and function coverage** (`92%` branch coverage):

```bash
npm run lint
npm run typecheck
npm run test:coverage
npm run build
```

## Deployment

### Vercel (Recommended)
1. Import the public repository (`https://github.com/aarvi2611/Prompt_wars_Hariom-Sharan.git`).
2. Add environment variables: `GEMINI_API_KEY` and `GEMINI_MODEL=gemini-2.5-flash`.
3. Click **Deploy**.

### Google Cloud Run
```bash
gcloud run deploy aegisops --source . --region asia-south1 --allow-unauthenticated \
  --set-env-vars GEMINI_API_KEY=YOUR_KEY,GEMINI_MODEL=gemini-2.5-flash
```
