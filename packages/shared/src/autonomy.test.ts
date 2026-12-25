import { describe, expect, it } from "vitest";
import {
  applyNightlyLevel,
  decideToolCall,
  evaluateDemotion,
  evaluatePromotion,
  type ActionTrackRecord,
} from "./autonomy";

function record(partial: Partial<ActionTrackRecord> = {}): ActionTrackRecord {
  return {
    actionType: "write",
    totalActions: 0,
    approvedActions: 0,
    overrides: 0,
    errors: 0,
    incidentsIn14Days: 0,
    incidentsIn30Days: 0,
    ...partial,
  };
}

describe("evaluatePromotion", () => {
  it("promotes probation to standard at 25 approved actions and <10% overrides", () => {
    const change = evaluatePromotion({
      currentLevel: "probation",
      record: record({ totalActions: 25, approvedActions: 25, overrides: 2 }),
    });
    expect(change).toMatchObject({ kind: "promote", to: "standard" });
  });

  it("holds probation when override rate is 10% or higher", () => {
    const change = evaluatePromotion({
      currentLevel: "probation",
      record: record({ totalActions: 30, approvedActions: 30, overrides: 3 }),
    });
    expect(change.kind).toBe("hold");
  });

  it("promotes standard to trusted at 100 actions, <3% overrides, no incidents", () => {
    const change = evaluatePromotion({
      currentLevel: "standard",
      record: record({ totalActions: 100, approvedActions: 100, overrides: 2 }),
    });
    expect(change).toMatchObject({ kind: "promote", to: "trusted" });
  });

  it("blocks trusted promotion when an incident occurred in 14 days", () => {
    const change = evaluatePromotion({
      currentLevel: "standard",
      record: record({
        totalActions: 120,
        approvedActions: 120,
        overrides: 1,
        incidentsIn14Days: 1,
      }),
    });
    expect(change.kind).toBe("hold");
  });

  it("promotes trusted to senior at 250 actions, <1% overrides, no 30-day incidents", () => {
    const change = evaluatePromotion({
      currentLevel: "trusted",
      record: record({ totalActions: 250, approvedActions: 250, overrides: 2 }),
    });
    expect(change).toMatchObject({ kind: "promote", to: "senior" });
  });
});

describe("evaluateDemotion", () => {
  it("demotes one level on incident", () => {
    const change = evaluateDemotion({
      currentLevel: "trusted",
      incident: true,
      errorRate: 0,
      sampleSize: 50,
    });
    expect(change).toMatchObject({ kind: "demote", to: "standard", reason: "incident" });
  });

  it("demotes one level on budget breach", () => {
    const change = evaluateDemotion({
      currentLevel: "standard",
      budgetBreach: true,
      errorRate: 0,
      sampleSize: 10,
    });
    expect(change).toMatchObject({ kind: "demote", to: "probation", reason: "budget_breach" });
  });

  it("demotes when error rate exceeds baseline with enough samples", () => {
    const change = evaluateDemotion({
      currentLevel: "senior",
      errorRate: 0.12,
      errorBaseline: 0.05,
      sampleSize: 40,
    });
    expect(change).toMatchObject({
      kind: "demote",
      to: "trusted",
      reason: "error_rate_above_baseline",
    });
  });

  it("does not demote probation further", () => {
    const change = evaluateDemotion({
      currentLevel: "probation",
      incident: true,
      errorRate: 1,
      sampleSize: 100,
    });
    expect(change.kind).toBe("hold");
  });
});

describe("applyNightlyLevel", () => {
  it("prefers demotion over promotion when both could apply", () => {
    const change = applyNightlyLevel({
      currentLevel: "standard",
      record: record({ totalActions: 120, approvedActions: 120, overrides: 0 }),
      budgetBreach: true,
      incident: false,
    });
    expect(change.kind).toBe("demote");
  });
});

describe("decideToolCall", () => {
  it("denies by default when the agent has no grant", () => {
    expect(
      decideToolCall({
        agentStatus: "active",
        hasGrant: false,
        actionType: "read",
        level: "senior",
        toolCritical: false,
      }),
    ).toBe("deny");
  });

  it("requires approval for probation writes", () => {
    expect(
      decideToolCall({
        agentStatus: "active",
        hasGrant: true,
        actionType: "write",
        level: "probation",
        toolCritical: false,
      }),
    ).toBe("require_approval");
  });

  it("allows standard writes and still gates destructive", () => {
    expect(
      decideToolCall({
        agentStatus: "active",
        hasGrant: true,
        actionType: "write",
        level: "standard",
        toolCritical: false,
      }),
    ).toBe("allow");
    expect(
      decideToolCall({
        agentStatus: "active",
        hasGrant: true,
        actionType: "destructive",
        level: "trusted",
        toolCritical: false,
      }),
    ).toBe("require_approval");
  });

  it("allows senior destructive unless the tool is critical", () => {
    expect(
      decideToolCall({
        agentStatus: "active",
        hasGrant: true,
        actionType: "destructive",
        level: "senior",
        toolCritical: false,
      }),
    ).toBe("allow");
    expect(
      decideToolCall({
        agentStatus: "active",
        hasGrant: true,
        actionType: "destructive",
        level: "senior",
        toolCritical: true,
      }),
    ).toBe("require_approval");
  });

  it("lets observe-only skip write approvals and strict require every write", () => {
    expect(
      decideToolCall({
        agentStatus: "active",
        hasGrant: true,
        actionType: "write",
        level: "probation",
        toolCritical: true,
        observeOnly: true,
      }),
    ).toBe("allow");
    expect(
      decideToolCall({
        agentStatus: "active",
        hasGrant: true,
        actionType: "write",
        level: "senior",
        toolCritical: false,
        requireWriteApproval: true,
      }),
    ).toBe("require_approval");
  });

  it("denies every call after termination", () => {
    expect(
      decideToolCall({
        agentStatus: "terminated",
        hasGrant: true,
        actionType: "read",
        level: "senior",
        toolCritical: false,
      }),
    ).toBe("deny");
  });
});
