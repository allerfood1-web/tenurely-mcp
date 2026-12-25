export const TOOL_POLICY_ENVIRONMENTS = ["production", "staging", "development"] as const;
export type ToolPolicyEnvironment = (typeof TOOL_POLICY_ENVIRONMENTS)[number];

export type ToolPolicyConstraints = {
  resourceGlobs: string[];
  maxCostPerCallUsd: number | null;
  environmentTag: ToolPolicyEnvironment | null;
  workspaceEnvironment: ToolPolicyEnvironment;
};

export const DEFAULT_TOOL_POLICY: ToolPolicyConstraints = {
  resourceGlobs: [],
  maxCostPerCallUsd: null,
  environmentTag: null,
  workspaceEnvironment: "production",
};

export type AbacDecision = {
  allowed: boolean;
  code: "allow" | "resource_glob" | "max_cost" | "environment";
  reason: string;
};

const GLOB_TOKEN = /^[A-Za-z0-9_.*?/-]{1,120}$/;

export function isToolPolicyEnvironment(value: unknown): value is ToolPolicyEnvironment {
  return value === "production" || value === "staging" || value === "development";
}

export function parseResourceGlobs(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const globs: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const value = item.trim();
    if (!value || !GLOB_TOKEN.test(value) || seen.has(value)) continue;
    seen.add(value);
    globs.push(value);
    if (globs.length >= 32) break;
  }
  return globs;
}

export function parseToolPolicy(raw: unknown): ToolPolicyConstraints {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const nested =
    value.toolPolicy && typeof value.toolPolicy === "object"
      ? (value.toolPolicy as Record<string, unknown>)
      : value;
  const maxCost =
    typeof nested.maxCostPerCallUsd === "number" && Number.isFinite(nested.maxCostPerCallUsd)
      ? Math.max(0, Math.round(nested.maxCostPerCallUsd * 10000) / 10000)
      : nested.maxCostPerCallUsd == null || nested.maxCostPerCallUsd === ""
        ? null
        : Number.isFinite(Number(nested.maxCostPerCallUsd))
          ? Math.max(0, Math.round(Number(nested.maxCostPerCallUsd) * 10000) / 10000)
          : null;
  return {
    resourceGlobs: parseResourceGlobs(nested.resourceGlobs),
    maxCostPerCallUsd: maxCost,
    environmentTag: isToolPolicyEnvironment(nested.environmentTag) ? nested.environmentTag : null,
    workspaceEnvironment: isToolPolicyEnvironment(nested.workspaceEnvironment)
      ? nested.workspaceEnvironment
      : DEFAULT_TOOL_POLICY.workspaceEnvironment,
  };
}

export function globToRegExp(glob: string): RegExp {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`, "i");
}

export function resourceMatchesGlob(resource: string, glob: string): boolean {
  return globToRegExp(glob).test(resource);
}

export function evaluateAbacConstraints(
  policy: ToolPolicyConstraints,
  input: {
    mcpServer: string;
    toolName: string;
    estimatedCostUsd?: number;
    environment?: string | null;
  },
): AbacDecision {
  const resource = `${input.mcpServer}/${input.toolName}`;
  if (policy.resourceGlobs.length > 0) {
    const matched = policy.resourceGlobs.some(
      (glob) => resourceMatchesGlob(resource, glob) || resourceMatchesGlob(input.toolName, glob),
    );
    if (!matched) {
      return {
        allowed: false,
        code: "resource_glob",
        reason: `${resource} is outside the allowed resource glob patterns.`,
      };
    }
  }

  if (policy.maxCostPerCallUsd != null) {
    const cost = Number.isFinite(input.estimatedCostUsd) ? Number(input.estimatedCostUsd) : 0;
    if (cost > policy.maxCostPerCallUsd) {
      return {
        allowed: false,
        code: "max_cost",
        reason: `Estimated call cost $${cost.toFixed(4)} exceeds the $${policy.maxCostPerCallUsd.toFixed(4)} per-call cap.`,
      };
    }
  }

  if (policy.environmentTag) {
    const environment = isToolPolicyEnvironment(input.environment)
      ? input.environment
      : policy.workspaceEnvironment;
    if (environment !== policy.environmentTag) {
      return {
        allowed: false,
        code: "environment",
        reason: `This policy is tagged ${policy.environmentTag}; the workspace is ${environment}.`,
      };
    }
  }

  return { allowed: true, code: "allow", reason: "ABAC constraints passed." };
}

export function previewToolPolicy(
  policy: ToolPolicyConstraints,
  samples: Array<{ mcpServer: string; toolName: string; estimatedCostUsd?: number }>,
): Array<{ mcpServer: string; toolName: string; decision: AbacDecision }> {
  return samples.map((sample) => ({
    mcpServer: sample.mcpServer,
    toolName: sample.toolName,
    decision: evaluateAbacConstraints(policy, sample),
  }));
}
