import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { z } from "zod";
import { actionTypeSchema, autonomyLevelSchema } from "./schemas";

export const tenurelyYamlGrantSchema = z.object({
  mcpServer: z.string().min(1).max(120),
  toolName: z.string().min(1).max(120),
  actionType: actionTypeSchema,
  schemaHash: z.string().max(128).nullable().optional(),
});

export const tenurelyYamlAgentSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(80),
  ownerUserId: z.string().uuid(),
  department: z.string().max(80).nullable().optional(),
  costCenter: z.string().max(40).nullable().optional(),
  status: z.string().min(1).max(40),
  monthlyBudgetUsd: z.number().nonnegative().max(1_000_000),
  grants: z.array(tenurelyYamlGrantSchema).default([]),
  autonomy: z
    .array(
      z.object({
        actionType: actionTypeSchema,
        level: autonomyLevelSchema,
      }),
    )
    .default([]),
});

export const tenurelyYamlBreakerSchema = z.object({
  metric: z.string().min(1).max(80),
  windowSeconds: z.number().int().positive().max(86_400),
  threshold: z.union([z.string(), z.number()]),
  enabled: z.boolean().default(true),
});

export const tenurelyYamlSchema = z.object({
  apiVersion: z.literal("tenurely/v1"),
  kind: z.literal("GovernancePolicy"),
  metadata: z.object({
    orgId: z.string().uuid(),
    name: z.string().min(1).max(120),
  }),
  spec: z.object({
    zdrEnabled: z.boolean().default(false),
    agents: z.array(tenurelyYamlAgentSchema).default([]),
    breakers: z.array(tenurelyYamlBreakerSchema).default([]),
    guardrails: z.record(z.string(), z.unknown()).default({}),
  }),
});

export type TenurelyYamlDocument = z.infer<typeof tenurelyYamlSchema>;

export function parseTenurelyYaml(
  raw: string,
): { ok: true; doc: TenurelyYamlDocument } | { ok: false; error: string } {
  if (raw.length > 200_000) return { ok: false, error: "tenurely.yaml exceeds 200 KB" };
  let parsed: unknown;
  try {
    parsed = parseYaml(raw);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "YAML parse failed" };
  }
  const result = tenurelyYamlSchema.safeParse(parsed);
  if (!result.success) {
    const issue = result.error.issues[0];
    return { ok: false, error: issue ? `${issue.path.join(".")}: ${issue.message}` : "Invalid tenurely.yaml" };
  }
  return { ok: true, doc: result.data };
}

export function serializeTenurelyYaml(doc: TenurelyYamlDocument): string {
  return stringifyYaml(doc, { lineWidth: 100, sortMapEntries: false });
}
