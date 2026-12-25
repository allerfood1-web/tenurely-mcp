import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { GovernanceBackend } from "./backend";
import { closeGovernanceMcpServer, createGovernanceMcpServer } from "./server";

function bearer(request: Request): string | undefined {
  return request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
}

export async function handleGovernanceMcpHttp(backend: GovernanceBackend, request: Request): Promise<Response> {
  const server = createGovernanceMcpServer({ backend, token: bearer(request) });
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } finally {
    await transport.close();
    await closeGovernanceMcpServer(server);
  }
}
