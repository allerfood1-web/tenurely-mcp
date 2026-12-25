import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { auditSigningSecret, hashAuditEvent, hmacSha256Hex, signCheckpoint, stableStringify, verifyAuditExport } from "./audit";

type Event = Record<string, unknown>;

function buildBundle() {
  const orgId = "00000000-0000-4000-8000-00000000c101";
  const events: Event[] = [];
  let prev = "genesis";
  const inputs = [
    { type: "agent.hired", payload: { name: "cli-agent" } },
    { type: "tool.call", payload: { tool: "github.list_pull_requests" } },
  ];
  inputs.forEach((input, i) => {
    const base = {
      orgId,
      seq: i + 1,
      type: input.type,
      actorType: "system",
      actorId: null,
      agentId: null,
      subjectType: null,
      subjectId: null,
      payload: input.payload as Record<string, unknown>,
      occurredAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
      prevHash: prev,
    };
    const eventHash = hashAuditEvent(base);
    events.push({ ...base, eventHash, hash: eventHash });
    prev = eventHash;
  });
  const checkpoint = { fromSeq: 1, toSeq: 2, headHash: prev, signature: signCheckpoint({ orgId, fromSeq: 1, toSeq: 2, headHash: prev }) };
  const unsigned = { orgId, exportedAt: new Date().toISOString(), keyId: "tenurely-hmac-v1", events, checkpoints: [checkpoint] };
  const signature = hmacSha256Hex(auditSigningSecret(), stableStringify(unsigned));
  return { ...unsigned, signature };
}

describe("tenurely CLI audit verifier", () => {
  it("accepts a well-formed signed export and rejects a tampered payload", async () => {
    const bundle = buildBundle();
    expect(verifyAuditExport(bundle).valid).toBe(true);

    const tampered = structuredClone(bundle) as unknown as { events: Array<{ payload: Record<string, unknown> }> };
    tampered.events[0]!.payload = { name: "tampered" };
    expect(verifyAuditExport(tampered).valid).toBe(false);

    const brokenChain = structuredClone(bundle) as unknown as { events: Array<{ prevHash: string }> };
    brokenChain.events[1]!.prevHash = "genesis";
    expect(verifyAuditExport(brokenChain).valid).toBe(false);

    const dir = mkdtempSync(join(tmpdir(), "tenurely-cli-"));
    const file = join(dir, "audit.json");
    writeFileSync(file, JSON.stringify(bundle));
    expect(verifyAuditExport(JSON.parse(await import("node:fs").then((fs) => fs.readFileSync(file, "utf8")))).valid).toBe(
      true,
    );
  });

  it("rejects non-object input", () => {
    expect(verifyAuditExport(null).valid).toBe(false);
    expect(verifyAuditExport("nope").valid).toBe(false);
  });
});
