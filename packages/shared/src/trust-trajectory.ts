export type TrustTrajectoryPoint = {
  day: string;
  score: number;
};

export type TrustHistorySample = {
  score: number;
  computedAt: string | Date;
};

export type TrustDailySample = {
  day: string;
  success: number;
  denied: number;
  total: number;
};

const DAY_MS = 86_400_000;

function utcDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function hashSeed(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function unitFromSeed(seed: string, index: number): number {
  const mixed = hashSeed(`${seed}:${index}`);
  return (mixed % 10_000) / 10_000;
}

function clampScore(value: number): number {
  return Math.round(Math.min(100, Math.max(0, value)) * 10) / 10;
}

function windowDays(now: Date, days: number): string[] {
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Array.from({ length: days }, (_, index) => utcDay(new Date(end - (days - 1 - index) * DAY_MS)));
}

export function buildTrustTrajectory(input: {
  seed: string;
  currentScore: number;
  history?: TrustHistorySample[];
  daily?: TrustDailySample[];
  now?: Date;
  days?: number;
}): TrustTrajectoryPoint[] {
  const days = input.days ?? 30;
  const now = input.now ?? new Date();
  const labels = windowDays(now, days);
  const historyByDay = new Map<string, number>();
  for (const sample of input.history ?? []) {
    const at = typeof sample.computedAt === "string" ? new Date(sample.computedAt) : sample.computedAt;
    if (Number.isNaN(at.getTime())) continue;
    historyByDay.set(utcDay(at), clampScore(sample.score));
  }
  const dailyByDay = new Map((input.daily ?? []).map((row) => [row.day, row]));
  const current = clampScore(input.currentScore);

  return labels.map((day, index) => {
    const historic = historyByDay.get(day);
    if (historic != null) return { day, score: index === labels.length - 1 ? current : historic };

    const daily = dailyByDay.get(day);
    if (daily && daily.total > 0) {
      const successRate = daily.success / daily.total;
      const denyRate = daily.denied / daily.total;
      const derived = clampScore(current * 0.55 + successRate * 25 + (1 - denyRate) * 20);
      return { day, score: index === labels.length - 1 ? current : derived };
    }

    const progress = days === 1 ? 1 : index / (days - 1);
    const start = clampScore(current - 8 + unitFromSeed(input.seed, 0) * 4);
    const wobble = (unitFromSeed(input.seed, index + 1) - 0.5) * 1.6;
    const interpolated = start + (current - start) * progress + (index === labels.length - 1 ? 0 : wobble);
    return { day, score: index === labels.length - 1 ? current : clampScore(interpolated) };
  });
}
