import { describe, expect, it } from "vitest";
import { buildTrustTrajectory } from "./trust-trajectory";

describe("trust trajectory", () => {
  it("returns 30 deterministic points that end on the current score", () => {
    const now = new Date("2026-12-25T12:00:00.000Z");
    const first = buildTrustTrajectory({ seed: "demo-standard", currentScore: 76.1, now });
    const second = buildTrustTrajectory({ seed: "demo-standard", currentScore: 76.1, now });
    expect(first).toHaveLength(30);
    expect(first).toEqual(second);
    expect(first[0]?.day).toBe("2026-11-26");
    expect(first[29]?.day).toBe("2026-12-25");
    expect(first[29]?.score).toBe(76.1);
  });

  it("prefers stored history and daily window telemetry over interpolation", () => {
    const now = new Date("2026-12-25T00:00:00.000Z");
    const series = buildTrustTrajectory({
      seed: "agent-1",
      currentScore: 81.4,
      now,
      history: [{ score: 70.2, computedAt: "2026-12-20T08:00:00.000Z" }],
      daily: [{ day: "2026-12-22", success: 9, denied: 1, total: 10 }],
    });
    expect(series.find((point) => point.day === "2026-12-20")?.score).toBe(70.2);
    expect(series.find((point) => point.day === "2026-12-22")?.score).toBe(85.3);
    expect(series.at(-1)?.score).toBe(81.4);
  });
});
