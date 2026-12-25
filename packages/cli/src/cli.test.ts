import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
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

import { runCli, verifyAuditFile } from "./index";

function writeBundle(bundle: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), "tenurely-cli-"));
  const file = join(dir, "audit.json");
  writeFileSync(file, JSON.stringify(bundle));
  return file;
}

function captureIo() {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    io: {
      stdout: (message: string) => stdout.push(message),
      stderr: (message: string) => stderr.push(message),
    },
  };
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

    const file = writeBundle(bundle);
    expect(verifyAuditExport(JSON.parse(readFileSync(file, "utf8"))).valid).toBe(true);
    expect(verifyAuditFile(file).valid).toBe(true);

    const captured = captureIo();
    const code = await runCli(["verify-audit", file], captured.io);
    expect(code).toBe(0);
    expect(JSON.parse(captured.stdout[0] ?? "{}")).toMatchObject({ valid: true });
    expect(captured.stderr).toEqual([]);
  });

  it("rejects non-object input", () => {
    expect(verifyAuditExport(null).valid).toBe(false);
    expect(verifyAuditExport("nope").valid).toBe(false);
  });

  it("parses CLI arguments, exit codes, and stdout/stderr in-process", async () => {
    const bundle = buildBundle();
    const validFile = writeBundle(bundle);
    const tampered = structuredClone(bundle) as unknown as { events: Array<{ payload: Record<string, unknown> }> };
    tampered.events[0]!.payload = { name: "tampered" };
    const tamperedFile = writeBundle(tampered);

    const missing = captureIo();
    expect(await runCli([], missing.io)).toBe(1);
    expect(missing.stderr.join("\n")).toContain("Usage:");
    expect(missing.stderr.join("\n")).toContain("tenurely verify-audit");
    expect(missing.stderr.join("\n")).toContain("tenurely init");
    expect(missing.stderr.join("\n")).toContain("tenurely connect");
    expect(missing.stderr.join("\n")).not.toContain("tenurely policy export");
    expect(missing.stdout).toEqual([]);

    const unknown = captureIo();
    expect(await runCli(["not-a-command"], unknown.io)).toBe(1);
    expect(unknown.stderr.join("\n")).toContain("tenurely verify-audit");

    const missingFile = captureIo();
    expect(await runCli(["verify-audit"], missingFile.io)).toBe(1);
    expect(missingFile.stderr.join("\n")).toContain("Usage:");

    const valid = captureIo();
    expect(await runCli(["verify-audit", validFile], valid.io)).toBe(0);
    expect(JSON.parse(valid.stdout[0] ?? "{}")).toMatchObject({ valid: true });
    expect(valid.stderr).toEqual([]);

    const invalid = captureIo();
    expect(await runCli(["verify-audit", tamperedFile], invalid.io)).toBe(2);
    expect(JSON.parse(invalid.stdout[0] ?? "{}")).toMatchObject({ valid: false });
    expect(invalid.stderr).toEqual([]);

    const init = captureIo();
    expect(await runCli(["init", "--base-url", "https://tenurely.test", "--agent-slug", "support"], init.io)).toBe(0);
    const snippets = JSON.parse(init.stdout[0] ?? "{}") as { proxyUrl?: string };
    expect(snippets.proxyUrl).toBe("https://tenurely.test/api/gateway/mcp/support");
    expect(init.stderr).toEqual([]);

    const connectMissing = captureIo();
    expect(await runCli(["connect", "--org", "acme"], connectMissing.io)).toBe(1);
    expect(connectMissing.stderr.join("\n")).toContain("Usage:");
  });
});

describe("tenurely CLI quick-connect catalog flags", () => {
  it("parses the docs one-liner and prints the exact client config", async () => {
    const captured = captureIo();
    const code = await runCli(
      ["connect", "--server", "stripe", "--client", "cursor", "--policy", "read-only-audit"],
      captured.io,
    );
    expect(code).toBe(0);
    expect(captured.stderr).toEqual([]);
    const payload = JSON.parse(captured.stdout[0] ?? "{}") as {
      cli?: string;
      config?: { mcpServers?: { stripe?: { url?: string; headers?: Record<string, string> } } };
    };
    expect(payload.cli).toBe("npx @tenurely/cli connect --server stripe --client cursor --policy read-only-audit");
    expect(payload.config?.mcpServers?.stripe?.url).toBe("https://<host>/api/gateway/mcp/<agent-slug>");
    expect(payload.config?.mcpServers?.stripe?.headers?.["X-Tenurely-Policy"]).toBe("read-only-audit");
    expect(payload.config?.mcpServers?.stripe?.headers?.["X-Tenurely-Upstream"]).toBe("stripe");
  });

  it("honors --dry-run for catalog flags without changing stdout shape", async () => {
    const captured = captureIo();
    const code = await runCli(
      ["connect", "--server", "github", "--client", "claude", "--policy", "engineering-balanced", "--dry-run"],
      captured.io,
    );
    expect(code).toBe(0);
    const payload = JSON.parse(captured.stdout[0] ?? "{}") as {
      dryRun?: boolean;
      client?: string;
      config?: { mcpServers?: { github?: { command?: string } } };
    };
    expect(payload.dryRun).toBe(true);
    expect(payload.client).toBe("claude");
    expect(payload.config?.mcpServers?.github?.command).toBe("npx");
  });

  it("rejects incomplete catalog flags instead of falling through to org connect", async () => {
    const captured = captureIo();
    const code = await runCli(["connect", "--server", "slack", "--client", "codex"], captured.io);
    expect(code).toBe(1);
    expect(captured.stderr.join("\n")).toContain("Unknown quick-connect flags");
    expect(captured.stdout).toEqual([]);
  });
});
