import { KILL_SWITCH_BUDGET_MS } from "./constants";

export type KillSwitchPlan = {
  agentId: string;
  revokeLiteLlmKey: boolean;
  removeObotProfile: boolean;
  deleteNangoConnections: boolean;
  revokeToolGrants: boolean;
  setStatusTerminated: boolean;
};

export type KillSwitchResult = {
  agentId: string;
  status: "terminated";
  revokedGrantCount: number;
  revokedKeyCount: number;
  durationMs: number;
  withinBudget: boolean;
  adapters: {
    litellm: "revoked" | "skipped" | "failed";
    obot: "removed" | "skipped" | "failed";
    nango: "deleted" | "skipped" | "failed";
  };
};

export function planKillSwitch(agentId: string): KillSwitchPlan {
  return {
    agentId,
    revokeLiteLlmKey: true,
    removeObotProfile: true,
    deleteNangoConnections: true,
    revokeToolGrants: true,
    setStatusTerminated: true,
  };
}

export function killSwitchWithinBudget(durationMs: number): boolean {
  return durationMs < KILL_SWITCH_BUDGET_MS;
}

/**
 * After termination, any subsequent tool call must fail closed.
 */
export function terminatedCallMustFail(status: string): boolean {
  return status === "terminated";
}
