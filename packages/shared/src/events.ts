import type { ActionType, ApprovalStatus, AutonomyLevel } from "./constants";

/** Inngest / internal event names. Tracks must not invent new names without a CONTRACTS.md PR. */
export const EVENT_NAMES = {
  agentHired: "agent/hired",
  agentKilled: "agent/killed",
  toolCallIngested: "tool_call/ingested",
  approvalRequested: "approval/requested",
  approvalDecided: "approval/decided",
  budgetThreshold: "budget/threshold",
  autonomyNightly: "autonomy/nightly",
  discoveryScanRequested: "discovery/scan.requested",
  reviewWeekly: "review/weekly",
} as const;

export type AgentHiredEvent = {
  name: typeof EVENT_NAMES.agentHired;
  data: {
    orgId: string;
    agentId: string;
    ownerUserId: string;
    monthlyBudgetUsd: number;
    hardCap: boolean;
  };
};

export type AgentKilledEvent = {
  name: typeof EVENT_NAMES.agentKilled;
  data: {
    orgId: string;
    agentId: string;
    killedByUserId: string;
    reason?: string;
  };
};

export type ApprovalRequestedEvent = {
  name: typeof EVENT_NAMES.approvalRequested;
  data: {
    orgId: string;
    agentId: string;
    approvalId: string;
    toolCallId: string;
    toolName: string;
    actionType: ActionType;
    expiresAt: string;
  };
};

export type ApprovalDecidedEvent = {
  name: typeof EVENT_NAMES.approvalDecided;
  data: {
    approvalId: string;
    status: Extract<ApprovalStatus, "approved" | "rejected" | "expired">;
    decidedBy: string | null;
  };
};

export type BudgetThresholdEvent = {
  name: typeof EVENT_NAMES.budgetThreshold;
  data: {
    orgId: string;
    agentId: string;
    ratio: number;
    threshold: 0.8 | 1;
    hardCap: boolean;
  };
};

export type AutonomyChangedEvent = {
  name: "autonomy/changed";
  data: {
    agentId: string;
    actionType: ActionType;
    from: AutonomyLevel;
    to: AutonomyLevel;
    reason: string;
  };
};
