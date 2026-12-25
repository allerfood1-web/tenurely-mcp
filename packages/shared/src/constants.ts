export const ACTION_TYPES = ["read", "write", "destructive"] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

export const AUTONOMY_LEVELS = ["probation", "standard", "trusted", "senior"] as const;
export type AutonomyLevel = (typeof AUTONOMY_LEVELS)[number];

export const AGENT_STATUSES = [
  "active",
  "throttled",
  "terminated",
  "paused",
  "quarantined_orphan",
] as const;
export type AgentStatus = (typeof AGENT_STATUSES)[number];

export const USER_ROLES = ["admin", "manager", "member"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const ORG_PLANS = ["free", "team", "growth"] as const;
export type OrgPlan = (typeof ORG_PLANS)[number];

export const APPROVAL_STATUSES = ["pending", "approved", "rejected", "expired"] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const TOOL_CALL_RESULTS = ["success", "error", "denied", "pending_approval"] as const;
export type ToolCallResult = (typeof TOOL_CALL_RESULTS)[number];

export const DISCOVERY_SOURCES = [
  "google_workspace",
  "microsoft_365",
  "openai",
  "anthropic",
  "slack",
  "github",
  "device_cli",
] as const;
export type DiscoverySource = (typeof DISCOVERY_SOURCES)[number];

export const DISCOVERY_KINDS = [
  "agent",
  "mcp_server",
  "api_key",
  "oauth_app",
  "bot",
  "spend",
] as const;
export type DiscoveryKind = (typeof DISCOVERY_KINDS)[number];

export const POLICY_DECISIONS = ["allow", "require_approval", "deny"] as const;
export type PolicyDecision = (typeof POLICY_DECISIONS)[number];

export const BUDGET_ALERT_RATIO = 0.8;
export const BUDGET_HARD_CAP_RATIO = 1;
export const APPROVAL_TIMEOUT_HOURS = 24;
export const KILL_SWITCH_BUDGET_MS = 5_000;

/** Default error-rate baseline used when an agent has no trailing history. */
export const DEFAULT_ERROR_BASELINE = 0.05;

export const PLAN_AGENT_LIMITS: Record<OrgPlan, number> = {
  free: 3,
  team: 25,
  growth: 100,
};
