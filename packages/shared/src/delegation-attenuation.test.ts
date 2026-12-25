import { describe, expect, it } from "vitest";
import {
  CASCADE_REVOCATION_STATUS,
  DELEGATION_FORMULA,
  DELEGATION_TIER_SCORES,
  DELEGATION_TOOL_PRESETS,
  attenuateDelegationScore,
  evaluateDelegationChain,
  scoreForDelegationTier,
  tierFromDelegationScore,
} from "./delegation-attenuation";

describe("delegation least-privilege attenuation", () => {
  it("computes effectiveScore as the min of caller and delegate scores", () => {
    expect(DELEGATION_FORMULA).toBe("effectiveScore = min(callerScore, delegateScore)");
    expect(attenuateDelegationScore(92.3, 58.4)).toBe(58.4);
    expect(attenuateDelegationScore(58.4, 92.3)).toBe(58.4);
    expect(attenuateDelegationScore(86.8, 86.8)).toBe(86.8);
  });

  it("never lets a lower-trust hop inherit the higher-trust hop's autonomy", () => {
    const seniorCaller = evaluateDelegationChain({
      callerTier: "senior",
      delegateTier: "probation",
      tool: "postgres.read_analytics",
      revoked: false,
    });
    expect(seniorCaller.effectiveScore).toBe(DELEGATION_TIER_SCORES.probation);
    expect(seniorCaller.effectiveTier).toBe("probation");
    expect(seniorCaller.effectiveScore).toBeLessThanOrEqual(seniorCaller.callerScore);
    expect(seniorCaller.effectiveScore).toBeLessThanOrEqual(seniorCaller.delegateScore);

    const probationCaller = evaluateDelegationChain({
      callerTier: "probation",
      delegateTier: "senior",
      tool: "postgres.read_analytics",
      revoked: false,
    });
    expect(probationCaller.effectiveScore).toBe(DELEGATION_TIER_SCORES.probation);
    expect(probationCaller.effectiveTier).toBe("probation");
    expect(probationCaller.attenuated).toBe(true);
  });

  it("is monotonic across every tier pair", () => {
    const tiers = Object.keys(DELEGATION_TIER_SCORES) as Array<keyof typeof DELEGATION_TIER_SCORES>;
    for (const callerTier of tiers) {
      for (const delegateTier of tiers) {
        const result = evaluateDelegationChain({
          callerTier,
          delegateTier,
          tool: "postgres.read_analytics",
          revoked: false,
        });
        expect(result.effectiveScore).toBe(Math.min(scoreForDelegationTier(callerTier), scoreForDelegationTier(delegateTier)));
        expect(result.effectiveScore).toBeLessThanOrEqual(result.callerScore);
        expect(result.effectiveScore).toBeLessThanOrEqual(result.delegateScore);
        expect(tierFromDelegationScore(result.effectiveScore)).toBe(result.effectiveTier);
      }
    }
  });

  it("cascades root-token revocation across every downstream hop", () => {
    const live = evaluateDelegationChain({
      callerTier: "senior",
      delegateTier: "trusted",
      tool: "stripe.refund_charge",
      revoked: false,
    });
    expect(live.hops.map((hop) => hop.status)).toEqual(["ACTIVE", "ACTIVE", "ACTIVE"]);
    expect(live.verdict).toBe("APPROVAL REQUIRED");

    const revoked = evaluateDelegationChain({
      callerTier: "senior",
      delegateTier: "trusted",
      tool: "stripe.refund_charge",
      revoked: true,
    });
    expect(revoked.hops).toHaveLength(3);
    expect(revoked.hops.every((hop) => hop.status === CASCADE_REVOCATION_STATUS)).toBe(true);
    expect(revoked.verdict).toBe(CASCADE_REVOCATION_STATUS);
    expect(revoked.decision).toBe("deny");
    expect(revoked.cascadeLatencyLabel).toBe("<10 ms");
  });

  it("emits a deterministic SHA-256 delegation receipt", () => {
    const first = evaluateDelegationChain({
      callerTier: "trusted",
      delegateTier: "standard",
      tool: "github.merge_pull_request",
      revoked: false,
    });
    const second = evaluateDelegationChain({
      callerTier: "trusted",
      delegateTier: "standard",
      tool: "github.merge_pull_request",
      revoked: false,
    });
    expect(first.receiptHash).toMatch(/^[0-9a-f]{64}$/);
    expect(first.receiptHash).toBe(second.receiptHash);

    const revoked = evaluateDelegationChain({
      callerTier: "trusted",
      delegateTier: "standard",
      tool: "github.merge_pull_request",
      revoked: true,
    });
    expect(revoked.receiptHash).not.toBe(first.receiptHash);
    expect(DELEGATION_TOOL_PRESETS.map((item) => item.label)).toEqual([
      "stripe.refund_charge · $450",
      "github.merge_pull_request · main",
      "postgres.read_analytics · prod_replica",
    ]);
  });
});
