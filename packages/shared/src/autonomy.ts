import {
  ACTION_TYPES,
  AUTONOMY_LEVELS,
  DEFAULT_ERROR_BASELINE,
  type ActionType,
  type AutonomyLevel,
  type PolicyDecision,
} from "./constants";

export const LEVEL_RANK: Record<AutonomyLevel, number> = {
  probation: 0,
  standard: 1,
  trusted: 2,
  senior: 3,
};

export type ActionTrackRecord = {
  actionType: ActionType;
  /** Successful + failed completed calls of this type. */
  totalActions: number;
  /** Calls that were approved by a human, or ran without needing approval. */
  approvedActions: number;
  /** Human overrides (rejected approvals or reversed actions). */
  overrides: number;
  errors: number;
  incidentsIn14Days: number;
  incidentsIn30Days: number;
};

export type PromotionInput = {
  currentLevel: AutonomyLevel;
  record: ActionTrackRecord;
};

export type DemotionReason = "incident" | "budget_breach" | "error_rate_above_baseline";

export type DemotionInput = {
  currentLevel: AutonomyLevel;
  incident?: boolean;
  budgetBreach?: boolean;
  errorRate: number;
  errorBaseline?: number;
  sampleSize: number;
};

export type LevelChange =
  | { kind: "promote"; from: AutonomyLevel; to: AutonomyLevel; reason: string }
  | { kind: "demote"; from: AutonomyLevel; to: AutonomyLevel; reason: DemotionReason }
  | { kind: "hold"; level: AutonomyLevel };

export function overrideRate(record: Pick<ActionTrackRecord, "overrides" | "totalActions">): number {
  if (record.totalActions <= 0) return 0;
  return record.overrides / record.totalActions;
}

export function errorRate(record: Pick<ActionTrackRecord, "errors" | "totalActions">): number {
  if (record.totalActions <= 0) return 0;
  return record.errors / record.totalActions;
}

export function nextLevel(level: AutonomyLevel): AutonomyLevel | null {
  const idx = AUTONOMY_LEVELS.indexOf(level);
  return AUTONOMY_LEVELS[idx + 1] ?? null;
}

export function previousLevel(level: AutonomyLevel): AutonomyLevel | null {
  const idx = AUTONOMY_LEVELS.indexOf(level);
  return idx > 0 ? (AUTONOMY_LEVELS[idx - 1] ?? null) : null;
}

/**
 * Promotion rules (per action type):
 * - probation → standard: 25+ approved actions, override rate < 10%
 * - standard → trusted: 100+ actions, override rate < 3%, no incidents in 14 days
 * - trusted → senior: 250+ actions, override rate < 1%, no incidents in 30 days
 *
 * Senior thresholds are a Sprint 1 default; product can tighten them later
 * without changing the state machine shape.
 */
export function evaluatePromotion(input: PromotionInput): LevelChange {
  const { currentLevel, record } = input;
  const rate = overrideRate(record);

  if (currentLevel === "probation") {
    if (record.approvedActions >= 25 && rate < 0.1) {
      return {
        kind: "promote",
        from: "probation",
        to: "standard",
        reason: "25+ approved actions and override rate under 10%",
      };
    }
  }

  if (currentLevel === "standard") {
    if (record.totalActions >= 100 && rate < 0.03 && record.incidentsIn14Days === 0) {
      return {
        kind: "promote",
        from: "standard",
        to: "trusted",
        reason: "100+ actions, override rate under 3%, no incidents in 14 days",
      };
    }
  }

  if (currentLevel === "trusted") {
    if (record.totalActions >= 250 && rate < 0.01 && record.incidentsIn30Days === 0) {
      return {
        kind: "promote",
        from: "trusted",
        to: "senior",
        reason: "250+ actions, override rate under 1%, no incidents in 30 days",
      };
    }
  }

  return { kind: "hold", level: currentLevel };
}

/**
 * Demote one level on an incident, a budget breach, or an error rate above baseline.
 * Floor is probation. Requires a minimum sample before error-rate demotion fires.
 */
export function evaluateDemotion(input: DemotionInput): LevelChange {
  const { currentLevel } = input;
  const down = previousLevel(currentLevel);
  if (!down) {
    return { kind: "hold", level: currentLevel };
  }

  if (input.incident) {
    return { kind: "demote", from: currentLevel, to: down, reason: "incident" };
  }
  if (input.budgetBreach) {
    return { kind: "demote", from: currentLevel, to: down, reason: "budget_breach" };
  }

  const baseline = input.errorBaseline ?? DEFAULT_ERROR_BASELINE;
  if (input.sampleSize >= 20 && input.errorRate > baseline) {
    return { kind: "demote", from: currentLevel, to: down, reason: "error_rate_above_baseline" };
  }

  return { kind: "hold", level: currentLevel };
}

export function applyNightlyLevel(input: {
  currentLevel: AutonomyLevel;
  record: ActionTrackRecord;
  budgetBreach: boolean;
  incident: boolean;
  errorBaseline?: number;
}): LevelChange {
  const demotion = evaluateDemotion({
    currentLevel: input.currentLevel,
    incident: input.incident,
    budgetBreach: input.budgetBreach,
    errorRate: errorRate(input.record),
    errorBaseline: input.errorBaseline,
    sampleSize: input.record.totalActions,
  });
  if (demotion.kind === "demote") return demotion;
  return evaluatePromotion({ currentLevel: input.currentLevel, record: input.record });
}

export type PolicyContext = {
  agentStatus: "active" | "throttled" | "terminated" | "paused" | "quarantined_orphan" | string;
  hasGrant: boolean;
  actionType: ActionType;
  level: AutonomyLevel;
  toolCritical: boolean;
  requireWriteApproval?: boolean;
  observeOnly?: boolean;
};

/**
 * Deny-by-default policy used by the control plane and mirrored in Cerbos.
 *
 * - terminated / no grant → deny
 * - throttled → deny writes and destructive (reads still allowed)
 * - critical tools → require approval at every level, including senior
 * - probation: writes and destructive need approval
 * - standard: writes allowed, destructive needs approval
 * - trusted: writes allowed, destructive needs approval
 * - senior: all allowed except critical
 */
export function decideToolCall(ctx: PolicyContext): PolicyDecision {
  if (ctx.agentStatus === "terminated") return "deny";
  if (ctx.agentStatus === "paused" || ctx.agentStatus === "quarantined_orphan") return "deny";
  if (!ctx.hasGrant) return "deny";
  if (ctx.agentStatus === "throttled" && ctx.actionType !== "read") return "deny";
  if (ctx.observeOnly) return "allow";
  if (ctx.toolCritical) return "require_approval";

  if (ctx.actionType === "read") return "allow";

  if (ctx.requireWriteApproval && (ctx.actionType === "write" || ctx.actionType === "destructive")) {
    return "require_approval";
  }

  if (ctx.level === "probation") return "require_approval";

  if (ctx.actionType === "write") return "allow";

  // destructive
  if (ctx.level === "senior") return "allow";
  return "require_approval";
}

export function emptyTrackRecord(actionType: ActionType): ActionTrackRecord {
  return {
    actionType,
    totalActions: 0,
    approvedActions: 0,
    overrides: 0,
    errors: 0,
    incidentsIn14Days: 0,
    incidentsIn30Days: 0,
  };
}

export function allActionTypes(): readonly ActionType[] {
  return ACTION_TYPES;
}
