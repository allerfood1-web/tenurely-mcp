import { describe, expect, it } from "vitest";
import {
  AUTONOMY_HYSTERESIS_SCENARIOS,
  HYSTERESIS_MIN_GOVERNED_CALLS,
  HYSTERESIS_TRUSTED_THRESHOLD,
  HYSTERESIS_WINDOW_DAYS,
  evaluateAutonomyHysteresis,
  hysteresisCrossedThreshold,
  hysteresisWindowSustainedAbove,
} from "./autonomy-hysteresis";

describe("earned autonomy hysteresis", () => {
  it("publishes the three deterministic lifecycle scenarios", () => {
    expect(AUTONOMY_HYSTERESIS_SCENARIOS.map((item) => item.id)).toEqual([
      "steady_clean_run",
      "policy_violation",
      "low_sample_guard",
    ]);
    expect(HYSTERESIS_WINDOW_DAYS).toBe(14);
    expect(HYSTERESIS_MIN_GOVERNED_CALLS).toBe(50);
    expect(HYSTERESIS_TRUSTED_THRESHOLD).toBe(80);
  });

  it("promotes a steady clean run only after a 14-day crossing of 80.0 and 142 calls", () => {
    const result = evaluateAutonomyHysteresis("steady_clean_run");
    expect(result.series).toHaveLength(14);
    expect(result.series[0]?.score).toBeLessThan(HYSTERESIS_TRUSTED_THRESHOLD);
    expect(hysteresisCrossedThreshold(result.series, HYSTERESIS_TRUSTED_THRESHOLD)).toBe(true);
    expect(result.series.at(-1)?.score).toBeGreaterThanOrEqual(HYSTERESIS_TRUSTED_THRESHOLD);
    expect(result.windowCalls).toBe(142);
    expect(result.windowCalls).toBeGreaterThanOrEqual(HYSTERESIS_MIN_GOVERNED_CALLS);
    expect(result.currentTier).toBe("trusted");
    expect(result.currentTierLabel).toBe("Trusted");
    expect(result.ledgerVerdict).toBe("PROMOTED · Trusted");
    expect(result.promotionSlow).toBe(true);
    expect(result.humanSignOffRequired).toBe(true);
    expect(result.humanSignOffRecorded).toBe(true);
    expect(result.demotionInstant).toBe(false);
    expect(evaluateAutonomyHysteresis("steady_clean_run")).toEqual(result);
  });

  it("demotes instantly and fail-closed after one unapproved prod write", () => {
    const result = evaluateAutonomyHysteresis("policy_violation");
    expect(result.series).toHaveLength(14);
    expect(result.series[12]?.score).toBe(88.4);
    expect(result.currentScore).toBe(58.4);
    expect(result.currentTier).toBe("probation");
    expect(result.currentTierLabel).toBe("Probation");
    expect(result.ledgerVerdict).toBe("DEMOTED · Fail-Closed");
    expect(result.demotionInstant).toBe(true);
    expect(result.auditEvent).toBe("autonomy.demoted.fail_closed");
    expect(result.hysteresisGate).toContain("unapproved prod write");
  });

  it("holds promotion when score 91.2 sits on a 14-call window", () => {
    const result = evaluateAutonomyHysteresis("low_sample_guard");
    expect(result.currentScore).toBe(91.2);
    expect(result.windowCalls).toBe(14);
    expect(result.windowCalls).toBeLessThan(HYSTERESIS_MIN_GOVERNED_CALLS);
    expect(result.currentTier).toBe("trusted");
    expect(result.ledgerVerdict).toBe("HELD · Minimum 50-call sample not met");
    expect(result.hysteresisGate).toBe("Minimum 50-call sample not met");
    expect(result.humanSignOffRecorded).toBe(false);
    expect(result.auditEvent).toBeNull();
    expect(hysteresisWindowSustainedAbove(result.series, 90)).toBe(false);
  });
});
