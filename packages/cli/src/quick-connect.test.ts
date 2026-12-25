import { describe, expect, it } from "vitest";
import {
  QUICK_CONNECT_CLIENTS,
  QUICK_CONNECT_POLICIES,
  QUICK_CONNECT_SERVERS,
  isQuickConnectClient,
  quickConnectCliOneLiner,
  quickConnectConfigPath,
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
  it("covers the eight enterprise servers, five hosts, and three policy presets", () => {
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
    expect(QUICK_CONNECT_CLIENTS).toEqual(["claude", "cursor", "claude-code", "windsurf", "codex"]);
    expect(QUICK_CONNECT_POLICIES).toEqual(["fintech-strict", "engineering-balanced", "read-only-audit"]);
  });

  it("renders copy-ready host configs and the catalog CLI one-liner", () => {
    const command = quickConnectCliOneLiner({ server: "stripe", client: "cursor", policy: "read-only-audit" });
    expect(command).toBe("npx @tenurely/cli connect --server stripe --client cursor --policy read-only-audit");
    const config = renderQuickConnectConfig({ server: "github", client: "claude", policy: "engineering-balanced" });
    expect(config).toContain("mcp-remote");
    expect(config).toContain("X-Tenurely-Policy: engineering-balanced");
    expect(quickConnectConfigPath("claude-code")).toBe("~/.claude.json");
    expect(renderQuickConnectConfig({ server: "vercel", client: "codex", policy: "fintech-strict" })).toContain(
      "[mcp_servers.vercel]",
    );
  });

  it("accepts all five host client values on tenurely connect --server", async () => {
    for (const client of QUICK_CONNECT_CLIENTS) {
      expect(isQuickConnectClient(client)).toBe(true);
      const captured = captureIo();
      const code = await runCli(
        ["connect", "--server", "stripe", "--client", client, "--policy", "fintech-strict"],
        captured.io,
      );
      expect(code).toBe(0);
      expect(captured.stderr).toEqual([]);
      const payload = JSON.parse(captured.stdout[0] ?? "{}") as {
        client?: string;
        cli?: string;
        configPath?: string;
      };
      expect(payload.client).toBe(client);
      expect(payload.cli).toBe(`npx @tenurely/cli connect --server stripe --client ${client} --policy fintech-strict`);
      expect(payload.configPath).toBe(quickConnectConfigPath(client));
    }
  });

  it("prints the catalog payload from tenurely connect --server", async () => {
    const captured = captureIo();
    const code = await runCli(
      ["connect", "--server", "slack", "--client", "claude-code", "--policy", "engineering-balanced"],
      captured.io,
    );
    expect(code).toBe(0);
    expect(captured.stderr).toEqual([]);
    expect(JSON.parse(captured.stdout[0] ?? "{}")).toEqual(
      renderQuickConnectPayload({ server: "slack", client: "claude-code", policy: "engineering-balanced" }),
    );
  });
});
