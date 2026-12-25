import { describe, expect, it } from "vitest";
import { computeAuditableRoi, computeQualityDiscount } from "./roi-formula";

describe("computeAuditableRoi", () => {
  it("applies the documented net ROI formula", () => {
    const result = computeAuditableRoi({
      verifiedOutcomes: 10,
      benchmarkHumanMinutes: 12,
      hourlyRateUsd: 150,
      complianceHoursSaved: 2,
      llmCostUsd: 20,
      platformCostUsd: 10,
    });
    // 10 * 12 / 60 * 150 = 300; compliance 300; cost 30; net 570
    expect(result.grossLaborValueUsd).toBe(300);
    expect(result.complianceValueUsd).toBe(300);
    expect(result.netRoiUsd).toBe(570);
    expect(result.lowSample).toBe(false);
    expect(result.netRoiMultiple).toBe(20);
  });

  it("applies quality discount and low-sample labeling", () => {
    const discounted = computeAuditableRoi({
      verifiedOutcomes: 10,
      benchmarkHumanMinutes: 12,
      hourlyRateUsd: 150,
      complianceHoursSaved: 0,
      llmCostUsd: 20,
      platformCostUsd: 0,
      qualityDiscount: 0.2,
    });
    expect(discounted.netLaborValueUsd).toBe(240);

    const low = computeAuditableRoi({
      verifiedOutcomes: 1,
      benchmarkHumanMinutes: 12,
      hourlyRateUsd: 150,
      complianceHoursSaved: 0,
      llmCostUsd: 1,
      platformCostUsd: 0,
    });
    expect(low.lowSample).toBe(true);
    expect(low.netRoiMultiple).toBeNull();
  });
});

describe("computeQualityDiscount", () => {
  it("matches the tenure-math quality discount", () => {
    expect(
      computeQualityDiscount({
        calls: 10,
        policyBlocks: 2,
        toolFailures: 1,
        approvalRejections: 1,
        approvals: 4,
      }),
    ).toBe(0.2025);
  });
});
