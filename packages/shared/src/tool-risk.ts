import type { ActionType, AutonomyLevel } from "./constants";

export const TOOL_RISK_CLASSES = ["read", "write", "critical.write"] as const;
export type ToolRiskClass = (typeof TOOL_RISK_CLASSES)[number];

export function classifyToolRisk(input: {
  actionType?: string | null;
  critical?: boolean | null;
  toolName?: string | null;
}): ToolRiskClass {
  const action = (input.actionType ?? "").toLowerCase();
  const name = (input.toolName ?? "").toLowerCase();
  if (input.critical || action === "destructive" || action === "critical.write") return "critical.write";
  if (/(^|[._-])(delete|drop|destroy|refund|merge|purge|truncate)([._-]|$)/.test(name)) {
    return "critical.write";
  }
  if (action === "write" || /^(post|create|update|write|send|share|comment)_/.test(name)) return "write";
  return "read";
}

export function minAutonomyForRisk(risk: ToolRiskClass): AutonomyLevel {
  if (risk === "critical.write") return "senior";
  if (risk === "write") return "standard";
  return "probation";
}

export function riskFromActionType(actionType: ActionType, critical?: boolean): ToolRiskClass {
  return classifyToolRisk({ actionType, critical });
}
