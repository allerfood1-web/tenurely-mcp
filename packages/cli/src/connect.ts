import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export type ConnectOptions = {
  org: string;
  token: string;
  baseUrl?: string;
  agentSlug?: string;
  cwd?: string;
  home?: string;
};

export type WrapResult = {
  gatewayUrl: string;
  discovered: string[];
  wrapped: string[];
  backups: string[];
};

type JsonObject = Record<string, unknown>;

export function gatewayUrlFor(options: ConnectOptions): string {
  const base = (options.baseUrl ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const slug = options.agentSlug ?? options.org;
  return `${base}/api/gateway/mcp/${slug}`;
}

export function discoverMcpConfigPaths(cwd: string, home: string): string[] {
  return [
    join(cwd, ".cursor", "mcp.json"),
    join(home, ".cursor", "mcp.json"),
    join(cwd, ".vscode", "mcp.json"),
    join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json"),
    join(home, ".config", "Claude", "claude_desktop_config.json"),
  ];
}

function readJson(path: string): JsonObject {
  if (!existsSync(path)) return {};
  const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  return parsed as JsonObject;
}

function tenurelyServer(gatewayUrl: string, token: string, vscode: boolean): JsonObject {
  if (vscode) {
    return {
      type: "http",
      url: gatewayUrl,
      headers: { Authorization: `Bearer ${token}` },
    };
  }
  return {
    url: gatewayUrl,
    headers: { Authorization: `Bearer ${token}` },
  };
}

export function wrapMcpConfig(input: {
  path: string;
  gatewayUrl: string;
  token: string;
}): { wrote: boolean; backup: string | null } {
  const vscode = input.path.endsWith(join(".vscode", "mcp.json")) || input.path.includes(`${join(".vscode", "mcp.json")}`);
  const current = readJson(input.path);
  const key = vscode || "servers" in current ? "servers" : "mcpServers";
  const existing = current[key];
  const servers = existing && typeof existing === "object" && !Array.isArray(existing) ? { ...(existing as JsonObject) } : {};
  servers.tenurely = tenurelyServer(input.gatewayUrl, input.token, key === "servers");
  const next = { ...current, [key]: servers };
  mkdirSync(dirname(input.path), { recursive: true });
  let backup: string | null = null;
  if (existsSync(input.path)) {
    backup = `${input.path}.tenurely.bak`;
    if (!existsSync(backup)) copyFileSync(input.path, backup);
  }
  writeFileSync(input.path, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  return { wrote: true, backup };
}

export function connectLocalMcp(options: ConnectOptions): WrapResult {
  if (!options.org.trim()) throw new Error("--org is required");
  if (!options.token.trim()) throw new Error("--token is required");
  const cwd = options.cwd ?? process.cwd();
  const home = options.home ?? homedir();
  const gatewayUrl = gatewayUrlFor(options);
  const discovered = discoverMcpConfigPaths(cwd, home).filter((path) => existsSync(path));
  const targets = discovered.length > 0 ? discovered : [join(cwd, ".cursor", "mcp.json")];
  const wrapped: string[] = [];
  const backups: string[] = [];
  for (const path of targets) {
    const result = wrapMcpConfig({ path, gatewayUrl, token: options.token });
    if (result.wrote) wrapped.push(path);
    if (result.backup) backups.push(result.backup);
  }
  return { gatewayUrl, discovered, wrapped, backups };
}
