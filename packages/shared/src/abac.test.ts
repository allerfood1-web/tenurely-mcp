import { describe, expect, it } from "vitest";
import {
  evaluateAbacConstraints,
  parseToolPolicy,
  previewToolPolicy,
  resourceMatchesGlob,
} from "./abac";

describe("ABAC tool policy constraints", () => {
  it("matches resource globs against server/tool and bare tool names", () => {
    expect(resourceMatchesGlob("github/list_pull_requests", "github/*")).toBe(true);
    expect(resourceMatchesGlob("stripe/create_refund", "github/*")).toBe(false);
    expect(resourceMatchesGlob("list_charges", "list_*")).toBe(true);
  });

  it("denies unmatched resources, over-cost calls, and environment mismatches", () => {
    const policy = parseToolPolicy({
      resourceGlobs: ["github/*", "slack/post_message"],
      maxCostPerCallUsd: 0.05,
      environmentTag: "production",
      workspaceEnvironment: "production",
    });
    expect(
      evaluateAbacConstraints(policy, { mcpServer: "github", toolName: "list_pull_requests", estimatedCostUsd: 0.01 })
        .allowed,
    ).toBe(true);
    expect(evaluateAbacConstraints(policy, { mcpServer: "stripe", toolName: "create_refund" }).code).toBe("resource_glob");
    expect(
      evaluateAbacConstraints(policy, {
        mcpServer: "github",
        toolName: "list_pull_requests",
        estimatedCostUsd: 0.2,
      }).code,
    ).toBe("max_cost");
    expect(
      evaluateAbacConstraints(
        { ...policy, workspaceEnvironment: "staging" },
        { mcpServer: "github", toolName: "list_pull_requests", environment: "staging" },
      ).code,
    ).toBe("environment");
  });

  it("previews a proposed policy without mutating state", () => {
    const preview = previewToolPolicy(
      parseToolPolicy({ resourceGlobs: ["github/*"], maxCostPerCallUsd: 1, environmentTag: null }),
      [
        { mcpServer: "github", toolName: "list_pull_requests", estimatedCostUsd: 0.01 },
        { mcpServer: "stripe", toolName: "create_refund", estimatedCostUsd: 0.01 },
      ],
    );
    expect(preview[0]?.decision.allowed).toBe(true);
    expect(preview[1]?.decision.allowed).toBe(false);
  });
});
