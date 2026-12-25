import { describe, expect, it } from "vitest";
import {
  TRUST_WEIGHTS,
  computeIncidentFreeStreak,
  computeTrustScore,
  signalsFromCounts,
} from "./trust-score";

describe("computeTrustScore", () => {
  it("uses the documented 35/30/15/10/10 weights", () => {
    expect(TRUST_WEIGHTS).toEqual({
      success: 0.35,
      compliance: 0.3,
      approval: 0.15,
      efficiency: 0.1,
      streak: 0.1,
    });
    const result = computeTrustScore({
      successRate: 1,
      complianceRate: 1,
      approvalAcceptanceRate: 1,
      costEfficiency: 1,
      incidentFreeStreak: 1,
      recentCriticalViolations: 0,
    });
    expect(result.score).toBe(100);
    expect(result.components.success.contribution).toBe(35);
    expect(result.components.compliance.contribution).toBe(30);
    expect(result.components.approval.contribution).toBe(15);
    expect(result.components.efficiency.contribution).toBe(10);
    expect(result.components.streak.contribution).toBe(10);
  });

  it("returns a deterministic weighted breakdown", () => {
    const result = computeTrustScore({
      successRate: 0.9,
      complianceRate: 0.8,
      approvalAcceptanceRate: 0.7,
      costEfficiency: 0.6,
      incidentFreeStreak: 0.5,
      recentCriticalViolations: 0,
    });
    expect(result.score).toBe(77);
    expect(result.promotionEligible).toBe(true);
  });

  it("caps the score and blocks promotion after a critical violation", () => {
    const result = computeTrustScore({
      successRate: 1,
      complianceRate: 1,
      approvalAcceptanceRate: 1,
      costEfficiency: 1,
      incidentFreeStreak: 1,
      recentCriticalViolations: 2,
    });
    expect(result.score).toBeLessThanOrEqual(40);
    expect(result.promotionEligible).toBe(false);
    expect(result.demoteImmediately).toBe(true);
  });
});

describe("signalsFromCounts", () => {
  it("folds latency into the efficiency pillar", () => {
    const signals = signalsFromCounts({
      total: 10,
      success: 10,
      denied: 0,
      approvalsRequested: 0,
      approvalsAccepted: 0,
      costUsd: 0,
      budgetUsd: 40,
      recentCriticalViolations: 0,
      p95LatencyMs: 1600,
      latencyTargetMs: 800,
      cleanDays: 30,
    });
    expect(signals.costEfficiency).toBe(0.75);
    expect(signals.incidentFreeStreak).toBe(1);
  });
});

describe("computeIncidentFreeStreak", () => {
  it("awards the 30-day clean-run bonus and decays after a critical violation", () => {
    expect(computeIncidentFreeStreak({ cleanDays: 30, recentCriticalViolations: 0 })).toBe(1);
    expect(computeIncidentFreeStreak({ cleanDays: 14, recentCriticalViolations: 0 })).toBe(0.85);
    expect(computeIncidentFreeStreak({ cleanDays: 30, recentCriticalViolations: 1 })).toBe(0.2);
  });
});
