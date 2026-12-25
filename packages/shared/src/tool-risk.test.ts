import { describe, expect, it } from "vitest";
import { classifyToolRisk, minAutonomyForRisk } from "./tool-risk";

describe("tool risk classification", () => {
  it("maps reads, writes, and critical writes to the required autonomy floor", () => {
    expect(classifyToolRisk({ actionType: "read", toolName: "list_pull_requests" })).toBe("read");
    expect(minAutonomyForRisk("read")).toBe("probation");
    expect(classifyToolRisk({ actionType: "write", toolName: "post_message" })).toBe("write");
    expect(minAutonomyForRisk("write")).toBe("standard");
    expect(classifyToolRisk({ actionType: "destructive", critical: true, toolName: "merge_pull_request" })).toBe(
      "critical.write",
    );
    expect(classifyToolRisk({ toolName: "create_refund" })).toBe("critical.write");
    expect(minAutonomyForRisk("critical.write")).toBe("senior");
  });
});
