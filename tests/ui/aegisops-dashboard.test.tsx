import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import HomePage from "@/app/page";
import { AegisOpsDashboard } from "@/components/AegisOpsDashboard";
import { runAutonomousAgent } from "@/lib/agent/orchestrator";

describe("AegisOpsDashboard (Accessibility & UI flow)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders accessible landmarks, labeled form controls, and executes a run", async () => {
    const sampleResult = await runAutonomousAgent({
      goal: "Research serverless deployment trade-offs between Cloud Run and Vercel, calculate projected monthly infrastructure budget for 12000 baseline units, and produce a production rollout plan.",
      scenarioMode: "mid_flight_budget_cut",
      executionMode: "sandbox",
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/health")) {
        return new Response(
          JSON.stringify({ status: "ok", geminiConfigured: false, model: "gemini-2.5-flash" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify(sampleResult), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    vi.stubGlobal("fetch", fetchMock);

    render(<HomePage />);

    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.getByRole("complementary")).toBeInTheDocument();
    const goalInput = screen.getByLabelText(/Agent Goal/i);
    expect(goalInput).toBeInTheDocument();
    expect(screen.getByLabelText(/Circumstance Shift/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Execution Engine/i)).toBeInTheDocument();

    fireEvent.change(goalInput, { target: { value: "short" } });
    expect(goalInput).toHaveAttribute("aria-invalid", "true");

    const outagePreset = screen.getByRole("button", {
      name: /Resilient Research \(Tool Outage\)/i,
    });
    fireEvent.click(outagePreset);
    expect(outagePreset).toHaveAttribute("aria-pressed", "true");
    expect(goalInput).toHaveAttribute("aria-invalid", "false");

    const submitBtn = screen.getByRole("button", { name: /Launch Autonomous Run/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText(/Completed with Adaptation/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/Dynamic Adaptations/i)).toBeInTheDocument();
    const copyBtn = screen.getByRole("button", { name: /Copy Brief/i });
    const exportBtn = screen.getByRole("button", { name: /Export JSON/i });
    const reAdaptBtn = screen.getByRole("button", { name: /Re-Adapt Plan/i });
    expect(copyBtn).toBeInTheDocument();
    expect(exportBtn).toBeInTheDocument();
    expect(reAdaptBtn).toBeInTheDocument();

    fireEvent.click(reAdaptBtn);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    });
    const createObjectUrlMock = vi.fn().mockReturnValue("blob:mock-url");
    const revokeObjectUrlMock = vi.fn();
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: createObjectUrlMock,
      revokeObjectURL: revokeObjectUrlMock,
    });

    fireEvent.click(copyBtn);
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledTimes(1);
    });

    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    fireEvent.click(exportBtn);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(createObjectUrlMock).toHaveBeenCalledTimes(1);
    expect(revokeObjectUrlMock).toHaveBeenCalledTimes(1);

    const resetBtn = screen.getByRole("button", { name: /Reset/i });
    fireEvent.click(resetBtn);
    expect(screen.queryByText(/Dynamic Adaptations/i)).not.toBeInTheDocument();
  });

  it("renders accessible alert banner when API returns an error", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/health")) {
        return new Response(
          JSON.stringify({ status: "ok", geminiConfigured: true, model: "gemini-2.5-flash" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ error: "Simulated API failure" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    });

    vi.stubGlobal("fetch", fetchMock);
    render(<AegisOpsDashboard />);

    await waitFor(() => {
      expect(screen.getByText(/Live Gemini Ready/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Launch Autonomous Run/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/Simulated API failure/i);
    });
  });
});
