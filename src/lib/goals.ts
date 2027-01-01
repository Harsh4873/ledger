import type { SavingsGoal } from '../types';
import { daysBetween } from './dates';
import { round2 } from './money';

export interface GoalProgress {
  remaining: number;
  pct: number;
  done: boolean;
  daysLeft: number | null;
  overdue: boolean;
  perMonthNeeded: number | null;
}

export function goalProgress(goal: SavingsGoal, now: string): GoalProgress {
  const remaining = round2(Math.max(0, goal.targetAmount - goal.savedAmount));
  const done = remaining <= 0;
  const rawPct = goal.targetAmount > 0 ? Math.round((goal.savedAmount / goal.targetAmount) * 100) : 0;
  const pct = done ? 100 : Math.min(99, Math.max(0, rawPct));

  if (!goal.targetDate) {
    return { remaining, pct, done, daysLeft: null, overdue: false, perMonthNeeded: null };
  }
  const daysLeft = daysBetween(now, goal.targetDate);
  const overdue = !done && daysLeft < 0;
  const perMonthNeeded = done
    ? null
    : daysLeft <= 30
      ? remaining
      : round2(remaining / (daysLeft / 30.4375));
  return { remaining, pct, done, daysLeft, overdue, perMonthNeeded };
}
