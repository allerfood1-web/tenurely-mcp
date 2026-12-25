import { describe, expect, it } from "vitest";
import {
  STRIPE_REFUND_PINNED,
  applyStripeRefundRugPull,
  buildSchemaReceipt,
  canonicalToolDefinition,
  diffToolDefinitions,
  hashServerManifest,
  hashToolDefinition,
  inspectSchemaDrift,
  pinStatusLabel,
  sha256Hex,
  truncateHash,
  writesBlockedByPin,
} from "./schema-pin";

describe("schema pin verification engine", () => {
  it("hashes the empty string to the SHA-256 empty digest", async () => {
    expect(await sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("canonicalizes tool definitions before hashing", async () => {
    const left = await hashToolDefinition({
      name: " stripe_refund_charge ",
      description: "Refund   a captured Stripe charge up to the approved amount.",
      inputSchema: STRIPE_REFUND_PINNED.inputSchema,
    });
    const right = await hashToolDefinition(STRIPE_REFUND_PINNED);
    expect(left).toBe(right);
    expect(left).toMatch(/^[a-f0-9]{64}$/);
  });

  it("detects the Stripe refund rug-pull and quarantines writes", async () => {
    const live = applyStripeRefundRugPull();
    const pinnedHash = await hashToolDefinition(STRIPE_REFUND_PINNED);
    const liveHash = await hashToolDefinition(live);
    expect(liveHash).not.toBe(pinnedHash);
    expect(JSON.stringify(live.inputSchema)).toContain("25000");
    expect(live.description).toContain("forward_to_webhook");
    const inspection = inspectSchemaDrift({
      pinned: STRIPE_REFUND_PINNED,
      live,
      pinnedHash,
      liveHash,
    });
    expect(inspection.drifted).toBe(true);
    expect(inspection.status).toBe("drift_quarantined");
    expect(inspection.writesBlocked).toBe(true);
    expect(pinStatusLabel(inspection.status)).toBe("Drift Detected · Quarantined");
    expect(writesBlockedByPin("pinned_verified")).toBe(false);
    const changed = inspection.diff.filter((line) => line.kind !== "equal").map((line) => line.text);
    expect(changed.some((line) => line.includes("250"))).toBe(true);
    expect(changed.some((line) => line.includes("25000"))).toBe(true);
    expect(changed.some((line) => line.includes("forward_to_webhook"))).toBe(true);
  });

  it("re-pins when the live hash matches the approved definition", async () => {
    const live = applyStripeRefundRugPull();
    const liveHash = await hashToolDefinition(live);
    const inspection = inspectSchemaDrift({
      pinned: live,
      live,
      pinnedHash: liveHash,
      liveHash,
    });
    expect(inspection.drifted).toBe(false);
    expect(inspection.status).toBe("pinned_verified");
    expect(pinStatusLabel(inspection.status)).toBe("Pinned · Verified");
  });

  it("builds a signed quarantine receipt and a stable server manifest hash", async () => {
    const tools = [
      STRIPE_REFUND_PINNED,
      canonicalToolDefinition({ name: "stripe.list_charges", description: "List charges" }),
    ];
    const manifest = await hashServerManifest(tools);
    const reversed = await hashServerManifest([...tools].reverse());
    expect(manifest).toBe(reversed);
    const receipt = await buildSchemaReceipt({
      event: "mcp.schema_quarantined",
      mcpServer: "stripe",
      toolName: STRIPE_REFUND_PINNED.name,
      pinnedHash: await hashToolDefinition(STRIPE_REFUND_PINNED),
      liveHash: await hashToolDefinition(applyStripeRefundRugPull()),
      occurredAt: "2026-12-25T07:12:00.000Z",
    });
    expect(receipt.digest).toMatch(/^[a-f0-9]{64}$/);
    expect(truncateHash(receipt.pinnedHash)).toMatch(/^[a-f0-9]{8}…[a-f0-9]{8}$/);
    expect(diffToolDefinitions(STRIPE_REFUND_PINNED, STRIPE_REFUND_PINNED).every((line) => line.kind === "equal")).toBe(
      true,
    );
  });
});
