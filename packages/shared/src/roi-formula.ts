export const LOW_SAMPLE_SPEND_USD = 5;
export const DEFAULT_BENCHMARK_MINUTES = 12;
export const DEFAULT_HOURLY_RATE_USD = 150;

export type AuditableRoiInput = {
  verifiedOutcomes: number;
  benchmarkHumanMinutes: number;
  hourlyRateUsd: number;
  complianceHoursSaved: number;
  llmCostUsd: number;
  platformCostUsd: number;
  qualityDiscount?: number;
};

export type AuditableRoiBreakdown = {
  laborHours: number;
  grossLaborValueUsd: number;
  qualityDiscount: number;
  netLaborValueUsd: number;
  complianceValueUsd: number;
  totalCostUsd: number;
  netRoiUsd: number;
  netRoiMultiple: number | null;
  lowSample: boolean;
  formula: string;
};

function roundUsd(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/**
 * Auditable ROI:
 * Net ROI ($) = (Verified Outcomes × Benchmark Human Minutes / 60 × Org Hourly Rate)
 *             + Compliance Hours Saved × Rate
 *             − (LLM Cost + Platform Cost)
 *
 * Quality discount, when supplied, reduces labor value using the tenure-math rule
 * and never invents a multiplier.
 */
export function computeAuditableRoi(input: AuditableRoiInput): AuditableRoiBreakdown {
  const outcomes = Math.max(0, input.verifiedOutcomes);
  const minutes = Math.max(0, input.benchmarkHumanMinutes);
  const rate = Math.max(0, input.hourlyRateUsd);
  const complianceHours = Math.max(0, input.complianceHoursSaved);
  const llm = Math.max(0, input.llmCostUsd);
  const platform = Math.max(0, input.platformCostUsd);
  const discount = Math.min(0.65, Math.max(0, input.qualityDiscount ?? 0));

  const laborHours = (outcomes * minutes) / 60;
  const grossLaborValueUsd = roundUsd(laborHours * rate);
  const netLaborValueUsd = roundUsd(grossLaborValueUsd * (1 - discount));
  const complianceValueUsd = roundUsd(complianceHours * rate);
  const totalCostUsd = roundUsd(llm + platform);
  const netRoiUsd = roundUsd(netLaborValueUsd + complianceValueUsd - totalCostUsd);
  const lowSample = totalCostUsd < LOW_SAMPLE_SPEND_USD;
  const netRoiMultiple = lowSample || totalCostUsd <= 0 ? null : round4((netLaborValueUsd + complianceValueUsd) / totalCostUsd);

  return {
    laborHours: round4(laborHours),
    grossLaborValueUsd,
    qualityDiscount: discount,
    netLaborValueUsd,
    complianceValueUsd,
    totalCostUsd,
    netRoiUsd,
    netRoiMultiple,
    lowSample,
    formula:
      "Net ROI ($) = (Verified Outcomes × Benchmark Human Minutes / 60 × Org Hourly Rate) + Compliance Hours Saved × Rate − (LLM Cost + Platform Cost)",
  };
}

export function computeQualityDiscount(input: {
  calls: number;
  policyBlocks: number;
  toolFailures: number;
  approvalRejections: number;
  approvals: number;
}): number {
  const blockRate = input.calls > 0 ? input.policyBlocks / input.calls : 0;
  const failRate = input.calls > 0 ? input.toolFailures / input.calls : 0;
  const rejectionRate = input.approvals > 0 ? input.approvalRejections / input.approvals : 0;
  return Math.min(0.65, blockRate * 0.45 + failRate * 0.25 + rejectionRate * 0.35);
}
