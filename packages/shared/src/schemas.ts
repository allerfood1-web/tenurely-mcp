import { z } from "zod";
import {
  ACTION_TYPES,
  AGENT_STATUSES,
  APPROVAL_STATUSES,
  AUTONOMY_LEVELS,
  DISCOVERY_KINDS,
  DISCOVERY_SOURCES,
  ORG_PLANS,
  TOOL_CALL_RESULTS,
  USER_ROLES,
} from "./constants";

export const actionTypeSchema = z.enum(ACTION_TYPES);
export const autonomyLevelSchema = z.enum(AUTONOMY_LEVELS);
export const agentStatusSchema = z.enum(AGENT_STATUSES);
export const userRoleSchema = z.enum(USER_ROLES);
export const orgPlanSchema = z.enum(ORG_PLANS);
export const approvalStatusSchema = z.enum(APPROVAL_STATUSES);
export const toolCallResultSchema = z.enum(TOOL_CALL_RESULTS);
export const discoverySourceSchema = z.enum(DISCOVERY_SOURCES);
export const discoveryKindSchema = z.enum(DISCOVERY_KINDS);

export const hireAgentSchema = z.object({
  name: z.string().min(2).max(80),
  ownerUserId: z.string().uuid(),
  description: z.string().max(500).optional(),
  department: z.string().max(80).optional(),
  monthlyBudgetUsd: z.number().positive().max(1_000_000),
  hardCap: z.boolean().default(true),
  grants: z
    .array(
      z.object({
        mcpServer: z.string().min(1).max(120),
        toolName: z.string().min(1).max(120),
        actionType: actionTypeSchema,
        critical: z.boolean().optional().default(false),
      }),
    )
    .min(1),
});
export type HireAgentInput = z.infer<typeof hireAgentSchema>;

export const killAgentSchema = z.object({
  confirmName: z.string().min(1),
  reason: z.string().max(500).optional(),
});

export const decideApprovalSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  note: z.string().max(500).optional(),
});

export const ingestToolCallSchema = z.object({
  agentId: z.string().uuid(),
  mcpServer: z.string().min(1),
  toolName: z.string().min(1),
  actionType: actionTypeSchema,
  argsHash: z.string().min(8).max(128),
  result: toolCallResultSchema,
  costUsd: z.number().nonnegative(),
  latencyMs: z.number().int().nonnegative(),
  approvedBy: z.string().uuid().nullable().optional(),
  taskId: z.string().max(120).optional(),
  error: z.string().max(2000).optional(),
});
export type IngestToolCallInput = z.infer<typeof ingestToolCallSchema>;

export const discoveryFindingSchema = z.object({
  orgId: z.string().uuid(),
  source: discoverySourceSchema,
  kind: discoveryKindSchema,
  detail: z.record(z.string(), z.unknown()),
  monthlyCostUsd: z.number().nonnegative().nullable(),
});
