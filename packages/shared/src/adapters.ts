/**
 * Adapter contracts for Track B (gateway) and later tracks.
 * Implementations live in services/*; the control plane depends only on these interfaces.
 * Never persist raw customer tokens — store vendor IDs only.
 */

export type LiteLlmVirtualKey = {
  keyId: string;
  /** Returned once at creation; never written to the database. */
  key?: string;
};

export interface LiteLlmAdapter {
  createVirtualKey(input: {
    agentId: string;
    orgId: string;
    monthlyBudgetUsd: number;
    hardCap: boolean;
  }): Promise<LiteLlmVirtualKey>;
  updateBudget(input: { keyId: string; monthlyBudgetUsd: number; hardCap: boolean }): Promise<void>;
  throttleKey(keyId: string): Promise<void>;
  revokeKey(keyId: string): Promise<void>;
  getSpendUsd(keyId: string): Promise<number>;
}

export interface ObotAdapter {
  upsertAccessProfile(input: {
    agentId: string;
    orgId: string;
    grants: Array<{ mcpServer: string; toolName: string }>;
  }): Promise<{ profileId: string }>;
  removeAccessProfile(agentId: string): Promise<void>;
  /** Stream or poll Obot audit logs into tool_calls. */
  ingestRecentCalls(sinceIso: string): Promise<number>;
}

export interface NangoAdapter {
  listConnectionIds(agentId: string): Promise<string[]>;
  deleteConnections(connectionIds: string[]): Promise<void>;
}

export interface CerbosAdapter {
  checkToolCall(input: {
    principalId: string;
    agentId: string;
    orgId: string;
    toolName: string;
    actionType: string;
    level: string;
    critical: boolean;
    granted: boolean;
    agentStatus: string;
  }): Promise<"allow" | "require_approval" | "deny">;
}

export interface SlackApprovalAdapter {
  postApprovalRequest(input: {
    approvalId: string;
    agentName: string;
    toolName: string;
    ownerSlackUserId?: string;
  }): Promise<{ channel: string; ts: string }>;
}

export type TraceAttributes = {
  "agent.id": string;
  "org.id": string;
};
