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
      token: "tnly_test_token",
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
    expect(wrapped.mcpServers.tenurely.headers.Authorization).toBe("Bearer tnly_test_token");
    const backup = JSON.parse(readFileSync(`${configPath}.tenurely.bak`, "utf8")) as {
      mcpServers: { github: { url: string } };
    };
    expect(backup.mcpServers.github.url).toBe("https://api.githubcopilot.com/mcp/");
  });

  it("wraps only the requested client config when --client is set", () => {
    const cwd = mkdtempSync(join(tmpdir(), "tenurely-connect-client-"));
    mkdirSync(join(cwd, ".cursor"), { recursive: true });
    mkdirSync(join(cwd, ".vscode"), { recursive: true });
    const cursorPath = join(cwd, ".cursor", "mcp.json");
    const vscodePath = join(cwd, ".vscode", "mcp.json");
    writeFileSync(cursorPath, JSON.stringify({ mcpServers: { github: { url: "https://cursor.example/mcp" } } }, null, 2));
    writeFileSync(vscodePath, JSON.stringify({ servers: { github: { url: "https://vscode.example/mcp" } } }, null, 2));

    const result = connectLocalMcp({
      org: "acme",
      token: "tnly_test_token",
      client: "vscode",
      baseUrl: "https://tenurely.test",
      agentSlug: "support",
      cwd,
      home: cwd,
    });

    expect(result.client).toBe("vscode");
    expect(result.wrapped).toEqual([vscodePath]);
    expect(result.wrapped).not.toContain(cursorPath);
    const vscode = JSON.parse(readFileSync(vscodePath, "utf8")) as {
      servers: { tenurely: { type: string; url: string } };
    };
    expect(vscode.servers.tenurely.type).toBe("http");
    expect(vscode.servers.tenurely.url).toBe("https://tenurely.test/api/gateway/mcp/support");
    const cursor = JSON.parse(readFileSync(cursorPath, "utf8")) as { mcpServers: { tenurely?: unknown } };
    expect(cursor.mcpServers.tenurely).toBeUndefined();
  });
});
