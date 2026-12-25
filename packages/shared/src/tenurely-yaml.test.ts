import { describe, expect, it } from "vitest";
import { parseTenurelyYaml, serializeTenurelyYaml, type TenurelyYamlDocument } from "./tenurely-yaml";

const sample: TenurelyYamlDocument = {
  apiVersion: "tenurely/v1",
  kind: "GovernancePolicy",
  metadata: { orgId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Example Org" },
  spec: {
    zdrEnabled: true,
    agents: [
      {
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        name: "Support Agent",
        ownerUserId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        department: "Support",
        costCenter: "SUP-200",
        status: "active",
        monthlyBudgetUsd: 25,
        grants: [{ mcpServer: "zendesk", toolName: "list_tickets", actionType: "read", schemaHash: null }],
        autonomy: [{ actionType: "read", level: "probation" }],
      },
    ],
    breakers: [{ metric: "denied_burst", windowSeconds: 120, threshold: "100", enabled: true }],
    guardrails: { injectionAction: "block" },
  },
};

describe("tenurely.yaml", () => {
  it("round-trips a Zod-validated document", () => {
    const yaml = serializeTenurelyYaml(sample);
    const parsed = parseTenurelyYaml(yaml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.doc.metadata.orgId).toBe(sample.metadata.orgId);
    expect(parsed.doc.spec.zdrEnabled).toBe(true);
    expect(parsed.doc.spec.agents[0]?.grants[0]?.toolName).toBe("list_tickets");
  });

  it("rejects a document that is missing apiVersion", () => {
    const parsed = parseTenurelyYaml("kind: GovernancePolicy\nmetadata:\n  name: x\n");
    expect(parsed.ok).toBe(false);
  });
});
