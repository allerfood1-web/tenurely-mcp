import { describe, expect, it } from "vitest";
import {
  QUICK_CONNECT_CLIENTS,
  QUICK_CONNECT_POLICIES,
  QUICK_CONNECT_SERVERS,
  quickConnectCliOneLiner,
  renderQuickConnectConfig,
  renderQuickConnectPayload,
} from "./quick-connect";
import { runCli } from "./run";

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

describe("MCP quick-connect catalog", () => {
  it("covers the eight enterprise servers, five clients, and three postures", () => {
    expect(QUICK_CONNECT_SERVERS).toEqual([
      "stripe",
      "github",
      "slack",
      "linear",
      "notion",
      "supabase",
      "hubspot",
      "vercel",
    ]);
    expect(QUICK_CONNECT_CLIENTS).toEqual(["claude", "cursor", "windsurf", "openai", "http"]);
    expect(QUICK_CONNECT_POLICIES).toEqual(["read-only", "approval-on-writes", "tier-gated"]);
  });

  it("renders copy-ready JSON and the catalog CLI one-liner", () => {
    const command = quickConnectCliOneLiner({ server: "stripe", client: "cursor", policy: "read-only" });
    expect(command).toBe("npx @tenurely/cli connect --server stripe --client cursor --policy read-only");
    const config = renderQuickConnectConfig({ server: "github", client: "claude", policy: "approval-on-writes" });
    expect(config).toContain("mcp-remote");
    expect(config).toContain("X-Tenurely-Policy: approval-on-writes");
    expect(JSON.parse(renderQuickConnectConfig({ server: "vercel", client: "http", policy: "tier-gated" }))).toMatchObject({
      transport: "streamable-http",
      upstream: "vercel",
      policy: "tier-gated",
    });
  });

  it("prints the catalog payload from tenurely connect --server", async () => {
    const captured = captureIo();
    const code = await runCli(
      ["connect", "--server", "slack", "--client", "openai", "--policy", "tier-gated"],
      captured.io,
    );
    expect(code).toBe(0);
    expect(captured.stderr).toEqual([]);
    expect(JSON.parse(captured.stdout[0] ?? "{}")).toEqual(
      renderQuickConnectPayload({ server: "slack", client: "openai", policy: "tier-gated" }),
    );
  });
});
