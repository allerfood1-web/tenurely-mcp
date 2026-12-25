import {
  evaluateDemotion,
  evaluatePromotion,
  nextLevel,
  overrideRate,
  previousLevel,
  type ActionTrackRecord,
  type DemotionInput,
  type LevelChange,
} from "./autonomy";
import { AUTONOMY_LEVELS, type AutonomyLevel } from "./constants";

export const TIER_LABELS: Record<AutonomyLevel, string> = {
  probation: "Probation",
  standard: "Standard",
  trusted: "Trusted",
  senior: "Senior Autonomous",
};

export type PromotionReasonCode =
  | "PROMOTE_PROBATION_STANDARD"
  | "PROMOTE_STANDARD_TRUSTED"
  | "PROMOTE_TRUSTED_SENIOR"
  | "HOLD_INSUFFICIENT_ACTIONS"
  | "HOLD_OVERRIDE_RATE"
  | "HOLD_INCIDENT_WINDOW"
  | "HOLD_TRUST_BELOW_GATE"
  | "HOLD_ALREADY_SENIOR"
  | "HOLD_SAFETY_FLOOR";

export type DemotionReasonCode =
  | "DEMOTE_INCIDENT"
  | "DEMOTE_BUDGET_BREACH"
  | "DEMOTE_ERROR_RATE"
  | "DEMOTE_SAFETY_FLOOR"
  | "DEMOTE_POLICY_VIOLATION"
  | "HOLD_FLOOR_PROBATION";

export type TierGate = {
  from: AutonomyLevel;
  to: AutonomyLevel;
  minGovernedActions: number;
  actionField: "approvedActions" | "totalActions";
  maxOverrideRate: number;
  incidentFreeDays: number;
  minTrustScore: number;
};

export const TIER_GATES: readonly TierGate[] = [
  {
    from: "probation",
    to: "standard",
    minGovernedActions: 25,
    actionField: "approvedActions",
    maxOverrideRate: 0.1,
    incidentFreeDays: 0,
    minTrustScore: 60,
  },
  {
    from: "standard",
    to: "trusted",
    minGovernedActions: 100,
    actionField: "totalActions",
    maxOverrideRate: 0.03,
    incidentFreeDays: 14,
    minTrustScore: 75,
  },
  {
    from: "trusted",
    to: "senior",
    minGovernedActions: 250,
    actionField: "totalActions",
    maxOverrideRate: 0.01,
    incidentFreeDays: 30,
    minTrustScore: 85,
  },
];

export type CriterionProgress = {
  id: "governed_actions" | "override_rate" | "incident_free_days" | "trust_score";
  label: string;
  current: number;
  required: number;
  unit: "count" | "rate" | "days" | "score";
  met: boolean;
  progress: number;
};

export type EarnedAutonomySnapshot = {
  currentLevel: AutonomyLevel;
  nextLevel: AutonomyLevel | null;
  gate: TierGate | null;
  criteria: CriterionProgress[];
  eligible: boolean;
  reasonCode: PromotionReasonCode | DemotionReasonCode;
  reason: string;
};

function clampProgress(current: number, required: number, invert = false): number {
  if (required <= 0) return 1;
  if (invert) {
    if (current <= required) return 1;
    return Math.max(0, Math.min(1, required / current));
  }
  return Math.max(0, Math.min(1, current / required));
}

export function gateForLevel(level: AutonomyLevel): TierGate | null {
  return TIER_GATES.find((gate) => gate.from === level) ?? null;
}

export function incidentFreeDays(record: ActionTrackRecord, gate: TierGate): number {
  if (gate.incidentFreeDays >= 30) return record.incidentsIn30Days === 0 ? 30 : 0;
  if (gate.incidentFreeDays >= 14) return record.incidentsIn14Days === 0 ? 14 : 0;
  return gate.incidentFreeDays;
}

export function evaluateEarnedAutonomy(input: {
  currentLevel: AutonomyLevel;
  record: ActionTrackRecord;
  trustScore: number;
  safetyFloorApplied?: boolean;
}): EarnedAutonomySnapshot {
  const { currentLevel, record, trustScore } = input;
  const upcoming = nextLevel(currentLevel);
  const gate = gateForLevel(currentLevel);

  if (input.safetyFloorApplied) {
    return {
      currentLevel,
      nextLevel: upcoming,
      gate,
      criteria: gate ? criteriaFor(gate, record, trustScore) : [],
      eligible: false,
      reasonCode: "HOLD_SAFETY_FLOOR",
      reason: "Safety floor is active. Promotion stays blocked until the incident window clears.",
    };
  }

  if (!gate || !upcoming) {
    return {
      currentLevel,
      nextLevel: null,
      gate: null,
      criteria: [],
      eligible: false,
      reasonCode: "HOLD_ALREADY_SENIOR",
      reason: "Senior Autonomous is the highest earned tier.",
    };
  }

  const criteria = criteriaFor(gate, record, trustScore);
  const actions = gate.actionField === "approvedActions" ? record.approvedActions : record.totalActions;
  const rate = overrideRate(record);
  const cleanDays = incidentFreeDays(record, gate);

  if (actions < gate.minGovernedActions) {
    return hold(currentLevel, upcoming, gate, criteria, "HOLD_INSUFFICIENT_ACTIONS", `Needs ${gate.minGovernedActions} governed actions.`);
  }
  if (rate >= gate.maxOverrideRate) {
    return hold(currentLevel, upcoming, gate, criteria, "HOLD_OVERRIDE_RATE", `Override rate must stay under ${gate.maxOverrideRate * 100}%.`);
  }
  if (cleanDays < gate.incidentFreeDays) {
    return hold(currentLevel, upcoming, gate, criteria, "HOLD_INCIDENT_WINDOW", `Needs ${gate.incidentFreeDays} incident-free days.`);
  }
  if (trustScore < gate.minTrustScore) {
    return hold(currentLevel, upcoming, gate, criteria, "HOLD_TRUST_BELOW_GATE", `Trust score must be at least ${gate.minTrustScore}.`);
  }

  const track = evaluatePromotion({ currentLevel, record });
  if (track.kind !== "promote") {
    return hold(currentLevel, upcoming, gate, criteria, "HOLD_INSUFFICIENT_ACTIONS", "Track-record gates are not met.");
  }

  const reasonCode: PromotionReasonCode =
    currentLevel === "probation"
      ? "PROMOTE_PROBATION_STANDARD"
      : currentLevel === "standard"
        ? "PROMOTE_STANDARD_TRUSTED"
        : "PROMOTE_TRUSTED_SENIOR";

  return {
    currentLevel,
    nextLevel: upcoming,
    gate,
    criteria,
    eligible: true,
    reasonCode,
    reason: `${TIER_LABELS[currentLevel]} → ${TIER_LABELS[upcoming]} gates are met. Human sign-off is still required.`,
  };
}

export function evaluateEarnedDemotion(input: DemotionInput & { safetyFloor?: boolean; policyViolation?: boolean }): {
  change: LevelChange;
  reasonCode: DemotionReasonCode | "HOLD";
} {
  if (input.currentLevel === "probation") {
    return { change: { kind: "hold", level: "probation" }, reasonCode: "HOLD_FLOOR_PROBATION" };
  }
  if (input.policyViolation) {
    const down = previousLevel(input.currentLevel);
    return {
      change: down
        ? { kind: "demote", from: input.currentLevel, to: down, reason: "incident" }
        : { kind: "hold", level: input.currentLevel },
      reasonCode: "DEMOTE_POLICY_VIOLATION",
    };
  }
  if (input.safetyFloor) {
    const down = previousLevel(input.currentLevel);
    return {
      change: down
        ? { kind: "demote", from: input.currentLevel, to: down, reason: "incident" }
        : { kind: "hold", level: input.currentLevel },
      reasonCode: "DEMOTE_SAFETY_FLOOR",
    };
  }
  const change = evaluateDemotion(input);
  if (change.kind !== "demote") return { change, reasonCode: "HOLD" };
  const reasonCode: DemotionReasonCode =
    change.reason === "incident"
      ? "DEMOTE_INCIDENT"
      : change.reason === "budget_breach"
        ? "DEMOTE_BUDGET_BREACH"
        : "DEMOTE_ERROR_RATE";
  return { change, reasonCode };
}

function criteriaFor(gate: TierGate, record: ActionTrackRecord, trustScore: number): CriterionProgress[] {
  const actions = gate.actionField === "approvedActions" ? record.approvedActions : record.totalActions;
  const rate = overrideRate(record);
  const cleanDays = incidentFreeDays(record, gate);
  const criteria: CriterionProgress[] = [
    {
      id: "governed_actions",
      label: "Governed actions",
      current: actions,
      required: gate.minGovernedActions,
      unit: "count",
      met: actions >= gate.minGovernedActions,
      progress: clampProgress(actions, gate.minGovernedActions),
    },
    {
      id: "override_rate",
      label: "Override rate",
      current: rate,
      required: gate.maxOverrideRate,
      unit: "rate",
      met: rate < gate.maxOverrideRate,
      progress: rate < gate.maxOverrideRate ? 1 : clampProgress(rate, gate.maxOverrideRate, true),
    },
  ];
  if (gate.incidentFreeDays > 0) {
    criteria.push({
      id: "incident_free_days",
      label: "Incident-free days",
      current: cleanDays,
      required: gate.incidentFreeDays,
      unit: "days",
      met: cleanDays >= gate.incidentFreeDays,
      progress: clampProgress(cleanDays, gate.incidentFreeDays),
    });
  }
  criteria.push({
    id: "trust_score",
    label: "Trust score",
    current: trustScore,
    required: gate.minTrustScore,
    unit: "score",
    met: trustScore >= gate.minTrustScore,
    progress: clampProgress(trustScore, gate.minTrustScore),
  });
  return criteria;
}

function hold(
  currentLevel: AutonomyLevel,
  upcoming: AutonomyLevel,
  gate: TierGate,
  criteria: CriterionProgress[],
  reasonCode: PromotionReasonCode,
  reason: string,
): EarnedAutonomySnapshot {
  return {
    currentLevel,
    nextLevel: upcoming,
    gate,
    criteria,
    eligible: false,
    reasonCode,
    reason,
  };
}

export function autonomyLevelIndex(level: AutonomyLevel): number {
  return AUTONOMY_LEVELS.indexOf(level);
}

export type PromotionBottleneck = {
  headline: string;
  bottleneckId: CriterionProgress["id"] | "safety_floor" | "senior" | "eligible" | null;
  qualifyingNote: string | null;
};

function formatRate(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function bottleneckHeadline(snapshot: EarnedAutonomySnapshot, criterion: CriterionProgress): string {
  const next = snapshot.nextLevel ? TIER_LABELS[snapshot.nextLevel] : "the next tier";
  if (criterion.id === "governed_actions") {
    const remaining = Math.max(0, Math.ceil(criterion.required - criterion.current));
    const actionWord = snapshot.gate?.actionField === "approvedActions" ? "approved actions" : "governed actions";
    return `Needs ${remaining} more ${actionWord}`;
  }
  if (criterion.id === "override_rate") {
    return `Override rate is ${formatRate(criterion.current)}; ${next} needs under ${formatRate(criterion.required)}`;
  }
  if (criterion.id === "incident_free_days") {
    const remaining = Math.max(0, Math.ceil(criterion.required - criterion.current));
    return `Needs ${remaining} more incident-free day${remaining === 1 ? "" : "s"}`;
  }
  const delta = Math.max(0, criterion.required - criterion.current);
  return `Needs +${delta.toFixed(1)} trust points (${criterion.current.toFixed(1)} / ${criterion.required.toFixed(1)}) to qualify for ${next}`;
}

function qualifyingNote(snapshot: EarnedAutonomySnapshot, bottleneckId: CriterionProgress["id"]): string | null {
  const next = snapshot.nextLevel ? TIER_LABELS[snapshot.nextLevel] : "the next tier";
  const others = snapshot.criteria.filter((row) => row.id !== bottleneckId && row.met);
  const preferred =
    others.find((row) => row.id === "override_rate") ??
    others.find((row) => row.id === "trust_score") ??
    others[0];
  if (!preferred) return null;
  if (preferred.id === "override_rate") {
    return `override rate (${formatRate(preferred.current)}) already qualifies for ${next}`;
  }
  if (preferred.id === "trust_score") {
    return `trust score (${preferred.current.toFixed(1)}) already qualifies for ${next}`;
  }
  if (preferred.id === "incident_free_days") {
    return `incident-free window already qualifies for ${next}`;
  }
  return `governed volume already qualifies for ${next}`;
}

/**
 * Name the single metric holding an agent back from the next earned tier,
 * and mention a criterion that already qualifies when one exists.
 */
export function diagnosePromotionBottleneck(snapshot: EarnedAutonomySnapshot): PromotionBottleneck {
  if (snapshot.reasonCode === "HOLD_ALREADY_SENIOR") {
    return {
      headline: "Senior Autonomous is the highest earned tier.",
      bottleneckId: "senior",
      qualifyingNote: null,
    };
  }
  if (snapshot.eligible) {
    return {
      headline: `${TIER_LABELS[snapshot.currentLevel]} gates are met. Human sign-off is still required.`,
      bottleneckId: "eligible",
      qualifyingNote: null,
    };
  }
  if (snapshot.reasonCode === "HOLD_SAFETY_FLOOR") {
    return {
      headline: "Safety floor is active. Promotion stays blocked until the incident window clears.",
      bottleneckId: "safety_floor",
      qualifyingNote: null,
    };
  }

  const unmet = snapshot.criteria.filter((row) => !row.met);
  const preferred =
    unmet.find((row) => {
      if (snapshot.reasonCode === "HOLD_INSUFFICIENT_ACTIONS") return row.id === "governed_actions";
      if (snapshot.reasonCode === "HOLD_OVERRIDE_RATE") return row.id === "override_rate";
      if (snapshot.reasonCode === "HOLD_INCIDENT_WINDOW") return row.id === "incident_free_days";
      if (snapshot.reasonCode === "HOLD_TRUST_BELOW_GATE") return row.id === "trust_score";
      return false;
    }) ??
    [...unmet].sort((left, right) => left.progress - right.progress)[0] ??
    null;

  if (!preferred) {
    return { headline: snapshot.reason, bottleneckId: null, qualifyingNote: null };
  }

  const note = preferred.id === "trust_score" ? null : qualifyingNote(snapshot, preferred.id);
  const headline = note ? `${bottleneckHeadline(snapshot, preferred)} — ${note}` : bottleneckHeadline(snapshot, preferred);
  return { headline, bottleneckId: preferred.id, qualifyingNote: note };
}
