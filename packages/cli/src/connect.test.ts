import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { connectLocalMcp } from "./connect";

describe("tenurely connect", () => {
  it("discovers local MCP configs, wraps them through the gateway, and preserves a backup", () => {
    const cwd = mkdtempSync(join(tmpdir(), "tenurely-connect-"));
    mkdirSync(join(cwd, ".cursor"), { recursive: true });
    const configPath = join(cwd, ".cursor", "mcp.json");
    writeFileSync(
      configPath,
      JSON.stringify({ mcpServers: { github: { url: "https://api.githubcopilot.com/mcp/" } } }, null, 2),
    );

    const result = connectLocalMcp({
      org: "acme",
      token: "test-agent-token",
      baseUrl: "https://tenurely.test",
      agentSlug: "support",
      cwd,
      home: cwd,
    });

    expect(result.discovered).toContain(configPath);
    expect(result.wrapped).toContain(configPath);
    expect(result.backups).toContain(`${configPath}.tenurely.bak`);
    const wrapped = JSON.parse(readFileSync(configPath, "utf8")) as {
      mcpServers: { tenurely: { url: string; headers: { Authorization: string } }; github: unknown };
    };
    expect(wrapped.mcpServers.github).toBeTruthy();
    expect(wrapped.mcpServers.tenurely.url).toBe("https://tenurely.test/api/gateway/mcp/support");
    expect(wrapped.mcpServers.tenurely.headers.Authorization).toBe("Bearer test-agent-token");
    const backup = JSON.parse(readFileSync(`${configPath}.tenurely.bak`, "utf8")) as {
      mcpServers: { github: { url: string } };
    };
    expect(backup.mcpServers.github.url).toBe("https://api.githubcopilot.com/mcp/");
  });
});
