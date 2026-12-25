import { describe, expect, it } from "vitest";
import { emptyTrackRecord } from "./autonomy";
import { evaluateEarnedAutonomy, evaluateEarnedDemotion, TIER_GATES } from "./earned-autonomy";

describe("earned autonomy gates", () => {
  it("publishes exact quantitative gates for every transition", () => {
    expect(TIER_GATES).toEqual([
      expect.objectContaining({ from: "probation", to: "standard", minGovernedActions: 25, minTrustScore: 60 }),
      expect.objectContaining({ from: "standard", to: "trusted", minGovernedActions: 100, incidentFreeDays: 14, minTrustScore: 75 }),
      expect.objectContaining({ from: "trusted", to: "senior", minGovernedActions: 250, incidentFreeDays: 30, minTrustScore: 85 }),
    ]);
  });

  it("promotes probation only when every criterion is met", () => {
    const ready = evaluateEarnedAutonomy({
      currentLevel: "probation",
      record: { ...emptyTrackRecord("write"), totalActions: 25, approvedActions: 25, overrides: 1 },
      trustScore: 72,
    });
    expect(ready.eligible).toBe(true);
    expect(ready.reasonCode).toBe("PROMOTE_PROBATION_STANDARD");
    expect(ready.criteria.every((row) => row.met)).toBe(true);

    const blocked = evaluateEarnedAutonomy({
      currentLevel: "probation",
      record: { ...emptyTrackRecord("write"), totalActions: 25, approvedActions: 25, overrides: 1 },
      trustScore: 50,
    });
    expect(blocked.eligible).toBe(false);
    expect(blocked.reasonCode).toBe("HOLD_TRUST_BELOW_GATE");
  });

  it("returns live progress for each criterion", () => {
    const snapshot = evaluateEarnedAutonomy({
      currentLevel: "standard",
      record: { ...emptyTrackRecord("write"), totalActions: 40, approvedActions: 40, overrides: 0 },
      trustScore: 80,
    });
    const actions = snapshot.criteria.find((row) => row.id === "governed_actions");
    expect(actions?.progress).toBe(0.4);
    expect(snapshot.reasonCode).toBe("HOLD_INSUFFICIENT_ACTIONS");
  });

  it("omits a zero-day incident gate from probation criteria", () => {
    const snapshot = evaluateEarnedAutonomy({
      currentLevel: "probation",
      record: { ...emptyTrackRecord("write"), totalActions: 32, approvedActions: 31, overrides: 1 },
      trustScore: 58.4,
    });
    expect(snapshot.criteria.some((row) => row.id === "incident_free_days")).toBe(false);
    expect(snapshot.reasonCode).toBe("HOLD_TRUST_BELOW_GATE");
  });

  it("emits deterministic demotion reason codes", () => {
    const demotion = evaluateEarnedDemotion({
      currentLevel: "trusted",
      incident: true,
      errorRate: 0,
      sampleSize: 40,
    });
    expect(demotion.reasonCode).toBe("DEMOTE_INCIDENT");
    expect(demotion.change).toMatchObject({ kind: "demote", to: "standard" });
  });
});
