import { describe, expect, it } from "vitest";
import { costPerSuccess, costPerTask, evaluateBudget } from "./budget";
import { killSwitchWithinBudget, planKillSwitch, terminatedCallMustFail } from "./kill-switch";

describe("evaluateBudget", () => {
  it("alerts at 80% without throttling", () => {
    const result = evaluateBudget({ monthlyUsd: 100, spentUsd: 80, hardCap: true });
    expect(result.shouldAlert80).toBe(true);
    expect(result.shouldThrottle).toBe(false);
    expect(result.breached).toBe(false);
  });

  it("throttles at 100% only when hard_cap is true", () => {
    expect(evaluateBudget({ monthlyUsd: 50, spentUsd: 50, hardCap: true }).shouldThrottle).toBe(
      true,
    );
    expect(evaluateBudget({ monthlyUsd: 50, spentUsd: 50, hardCap: false }).shouldThrottle).toBe(
      false,
    );
    expect(evaluateBudget({ monthlyUsd: 50, spentUsd: 50, hardCap: false }).breached).toBe(true);
  });
});

describe("payroll math", () => {
  it("computes cost per task and cost per success", () => {
    expect(costPerTask(10, 4)).toBe(2.5);
    expect(costPerSuccess(10, 4, 0.25)).toBeCloseTo(10 / 3);
    expect(costPerTask(10, 0)).toBeNull();
  });
});

describe("kill switch", () => {
  it("plans a full revoke of keys, grants, and vendor connections", () => {
    expect(planKillSwitch("agent-1")).toEqual({
      agentId: "agent-1",
      revokeLiteLlmKey: true,
      removeObotProfile: true,
      deleteNangoConnections: true,
      revokeToolGrants: true,
      setStatusTerminated: true,
    });
  });

  it("requires completion under 5 seconds and fail-closed follow-up calls", () => {
    expect(killSwitchWithinBudget(4999)).toBe(true);
    expect(killSwitchWithinBudget(5000)).toBe(false);
    expect(terminatedCallMustFail("terminated")).toBe(true);
    expect(terminatedCallMustFail("active")).toBe(false);
  });
});
