# Tenurely™

**Earned autonomy for AI agents.**

Tenurely governs AI agents at the MCP tool layer. Agents start on probation, earn autonomy through a clean track record, and every governed action can be checked against a signed audit trail.

This repository is the open-source part of Tenurely: the governance MCP server and SDK, the policy and trust-tier library, and the CLI. The hosted Tenurely platform, which adds the multi-tenant control plane, dashboards, and managed gateway, is available at [tenurely-web.vercel.app](https://tenurely-web.vercel.app).

## Architecture

```mermaid
flowchart LR
  Agent["AI agent<br/>(Claude, Cursor, custom MCP client)"]
  Gov["Tenurely MCP governance server / SDK"]
  Policy["Policy and trust-tier evaluation<br/>Probation -> Standard -> Trusted -> Senior"]
  Tools["Upstream MCP tools"]
  Receipt["Signed audit receipt<br/>(hash chain + HMAC-SHA256)"]

  Agent -->|"MCP tool call + agent bearer token"| Gov
  Gov --> Policy
  Policy -->|"allowed by tier, grant, and budget"| Tools
  Policy -->|"approval requested or denied"| Agent
  Gov --> Receipt
  Tools --> Receipt
```

The governance server in this repository exposes three MCP tools to an authenticated agent:

| Tool | Purpose |
| --- | --- |
| `get_my_tenure_status` | Returns the agent's tier (0-3), level, remaining monthly budget, allowed scopes, and probation status. |
| `request_scope_elevation` | Creates a pending human-approval request tied to a trace ID and returns a receipt hash. |
| `report_outcome_metric` | Attaches a business outcome (for example, tickets resolved) to a known trace ID for ROI tracking. |

Storage sits behind the `GovernanceBackend` interface. `MemoryGovernanceBackend` is included for local runs and tests; the hosted platform supplies its own backend.

## Packages

| Package | Description |
| --- | --- |
| [`@tenurely/mcp-governance`](packages/mcp-governance) | Governance MCP server (stdio and Streamable HTTP), tool input schemas, and the `GovernanceBackend` contract with an in-memory implementation. |
| [`@tenurely/shared`](packages/shared) | Trust-tier promotion and demotion rules, deny-by-default tool-call policy, budget evaluation, kill-switch planning, the deterministic trust score, earned-autonomy promotion gates, the auditable ROI formula, and the `tenurely.yaml` policy schema. |
| [`@tenurely/cli`](packages/cli) | `tenurely` CLI: offline verification of signed audit exports, gateway config snippets, and local MCP client wiring. |

## Quickstart

Requires Node.js 22 or newer and pnpm 10.

```bash
git clone https://github.com/<owner>/tenurely-mcp.git
cd tenurely-mcp
pnpm install
pnpm build
pnpm test
```

### Run the governance MCP server over stdio

```bash
# Optional: seed local agents from a JSON file
TENURELY_AGENTS_FILE=./agents.json TENURELY_AGENT_TOKEN=your-agent-token \
  node packages/mcp-governance/bin/tenurely-mcp-governance.js
```

`agents.json` is a JSON array of agent seeds:

```json
[
  {
    "id": "agent-1",
    "orgId": "org-1",
    "token": "your-agent-token",
    "monthlyBudgetUsd": 40,
    "levels": ["standard"],
    "grants": ["github.list_pull_requests"],
    "traceIds": ["trace-1234"]
  }
]
```

Only the SHA-256 hash of each token is kept in memory.

### Use the SDK

```ts
import {
  MemoryGovernanceBackend,
  createGovernanceMcpServer,
  handleGovernanceMcpHttp,
} from "@tenurely/mcp-governance";

const backend = new MemoryGovernanceBackend();
backend.registerAgent({
  id: "agent-1",
  orgId: "org-1",
  token: process.env.TENURELY_AGENT_TOKEN!,
  monthlyBudgetUsd: 40,
  levels: ["probation"],
  grants: ["github.list_pull_requests"],
});

// stdio or any MCP transport
const server = createGovernanceMcpServer({
  backend,
  token: process.env.TENURELY_AGENT_TOKEN,
});

// Streamable HTTP (Web Standard Request/Response)
export async function POST(request: Request): Promise<Response> {
  return handleGovernanceMcpHttp(backend, request);
}
```

The HTTP handler reads the agent token from the `Authorization: Bearer` header.

### Evaluate policy and trust tiers

```ts
import { decideToolCall, evaluatePromotion, computeTrustScore } from "@tenurely/shared";

const decision = decideToolCall({
  agentStatus: "active",
  hasGrant: true,
  actionType: "write",
  level: "probation",
  toolCritical: false,
});
// "require_approval"

const change = evaluatePromotion({
  currentLevel: "probation",
  record: {
    actionType: "write",
    totalActions: 30,
    approvedActions: 28,
    overrides: 1,
    errors: 0,
    incidentsIn14Days: 0,
    incidentsIn30Days: 0,
  },
});
// { kind: "promote", from: "probation", to: "standard", ... }

const trust = computeTrustScore({
  successRate: 0.98,
  complianceRate: 0.99,
  approvalAcceptanceRate: 0.95,
  costEfficiency: 0.8,
  recentCriticalViolations: 0,
});
```

Promotion rules implemented in `@tenurely/shared`:

- Probation to Standard: 25+ approved actions and an override rate under 10%.
- Standard to Trusted: 100+ actions, an override rate under 3%, and no incidents in 14 days.
- Trusted to Senior: 250+ actions, an override rate under 1%, and no incidents in 30 days.

An incident, a budget breach, or an error rate above baseline (with at least 20 actions) demotes the agent one level, down to Probation.

### Trust score, promotion gates, and ROI

The trust score is deterministic and uses five weighted pillars (`TRUST_WEIGHTS`):

| Pillar | Weight |
| --- | --- |
| Execution reliability | 35% |
| Policy compliance | 30% |
| Human approval alignment | 15% |
| Cost and latency efficiency | 10% |
| Incident-free streak | 10% |

The safety floor is 40 and the promotion threshold is 75. `signalsFromCounts` derives the pillar signals from raw governed-call counts, including p95 latency against the org target (default 800 ms) and clean-run days.

`evaluateEarnedAutonomy` (`earned-autonomy.ts`) reports each tier gate with live progress and reason codes, so a caller can show why an agent was or was not promoted. `computeAuditableRoi` (`roi-formula.ts`) returns an itemized Net ROI breakdown: labor hours, gross labor value, quality discount, compliance value, and LLM plus platform cost.

```ts
import { computeTrustScore, signalsFromCounts, evaluateEarnedAutonomy, computeAuditableRoi, TRUST_WEIGHTS } from "@tenurely/shared";
```

`forecastAutonomyAndRoi` (`autonomy-forecast.ts`) projects time to the next earned tier and the ROI over a chosen horizon. `diagnosePromotionBottleneck` (`earned-autonomy.ts`) names the single metric holding an agent back from its next tier. `evaluateAbacConstraints` (`abac.ts`) checks tool calls against resource globs, a per-call cost cap, and an environment tag.

### CLI

```bash
# Print gateway configuration snippets for Cursor, Claude Desktop, and Windsurf
node packages/cli/bin/tenurely.js init --base-url https://tenurely-web.vercel.app --agent-slug support-agent

# Verify a signed audit export (exit 0 when valid, exit 2 when invalid)
node packages/cli/bin/tenurely.js verify-audit ./audit-export.json

# Add the Tenurely gateway to local MCP client configs (originals are backed up to *.tenurely.bak)
node packages/cli/bin/tenurely.js connect --org acme --token "$TENURELY_AGENT_TOKEN" \
  --base-url https://tenurely-web.vercel.app --agent-slug support-agent
```

`verify-audit` checks the event hash chain, checkpoint signatures, and the bundle signature. Signature checks use `AUDIT_SIGNING_SECRET` when set, and the local development default otherwise.

## Hosted platform

The managed Tenurely platform, including the MCP gateway, approvals, dashboards, and audit exports, is live at [https://tenurely-web.vercel.app](https://tenurely-web.vercel.app).

## License

MIT. See [LICENSE](LICENSE).

© 2026 Tenurely
