import { describe, expect, it } from "vitest";
import { emptyTrackRecord } from "./autonomy";
import { forecastAutonomyAndRoi } from "./autonomy-forecast";
import { diagnosePromotionBottleneck, evaluateEarnedAutonomy } from "./earned-autonomy";

describe("autonomy and ROI forecast", () => {
  it("computes trust, projected tier, and a 12-month ROI curve from the shared engines", () => {
    const forecast = forecastAutonomyAndRoi({
      monthlyGovernedCalls: 400,
      hourlyRateUsd: 150,
      executionSuccessRate: 0.96,
      overrideRate: 0.018,
      avgCostPerCallUsd: 0.04,
    });
    expect(forecast.trust.score).toBeGreaterThan(75);
    expect(forecast.trust.components.success.weight).toBe(0.35);
    expect(forecast.trust.components.compliance.weight).toBe(0.3);
    expect(forecast.trust.components.approval.weight).toBe(0.15);
    expect(forecast.monthly).toHaveLength(12);
    expect(forecast.monthly[11]?.cumulativeNetRoiUsd).toBe(forecast.yearNetRoiUsd);
    expect(forecast.projectedTierLabel.length).toBeGreaterThan(0);
    expect(forecast.yearNetRoiUsd).toBeGreaterThan(0);
  });

  it("labels low-sample spend under $5", () => {
    const forecast = forecastAutonomyAndRoi({
      monthlyGovernedCalls: 20,
      hourlyRateUsd: 150,
      executionSuccessRate: 0.9,
      overrideRate: 0.05,
      avgCostPerCallUsd: 0.1,
    });
    expect(forecast.monthlySpendUsd).toBe(2);
    expect(forecast.lowSample).toBe(true);
  });
});

describe("promotion bottleneck diagnostics", () => {
  it("names remaining approved actions and a qualifying override rate", () => {
    const snapshot = evaluateEarnedAutonomy({
      currentLevel: "standard",
      record: { ...emptyTrackRecord("write"), totalActions: 89, approvedActions: 89, overrides: 1 },
      trustScore: 80,
    });
    const diagnosis = diagnosePromotionBottleneck(snapshot);
    expect(diagnosis.bottleneckId).toBe("governed_actions");
    expect(diagnosis.headline).toContain("Needs 11 more governed actions");
    expect(diagnosis.headline).toContain("override rate (1.1%) already qualifies for Trusted");
  });
});
