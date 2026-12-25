import { BUDGET_ALERT_RATIO, BUDGET_HARD_CAP_RATIO } from "./constants";

export type BudgetSnapshot = {
  monthlyUsd: number;
  spentUsd: number;
  hardCap: boolean;
};

export type BudgetEvaluation = {
  ratio: number;
  remainingUsd: number;
  shouldAlert80: boolean;
  shouldThrottle: boolean;
  breached: boolean;
};

export function evaluateBudget(snapshot: BudgetSnapshot): BudgetEvaluation {
  const monthly = Math.max(snapshot.monthlyUsd, 0);
  const spent = Math.max(snapshot.spentUsd, 0);
  const ratio = monthly === 0 ? (spent > 0 ? 1 : 0) : spent / monthly;
  const remainingUsd = Math.max(monthly - spent, 0);
  const breached = ratio >= BUDGET_HARD_CAP_RATIO;
  return {
    ratio,
    remainingUsd,
    shouldAlert80: ratio >= BUDGET_ALERT_RATIO,
    shouldThrottle: Boolean(snapshot.hardCap) && breached,
    breached,
  };
}

export function costPerTask(totalCostUsd: number, tasksDone: number): number | null {
  if (tasksDone <= 0) return null;
  return totalCostUsd / tasksDone;
}

export function costPerSuccess(
  totalCostUsd: number,
  tasksDone: number,
  errorRate: number,
): number | null {
  const successes = tasksDone * (1 - errorRate);
  if (successes <= 0) return null;
  return totalCostUsd / successes;
}
