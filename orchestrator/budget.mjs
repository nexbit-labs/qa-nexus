// Token budget for a run: state.budget = { maxTokens, usedTokens }; policy from config.budgets.
export function addTokens(state, n) {
  state.budget ??= { maxTokens: null, usedTokens: 0 };
  state.budget.usedTokens += Number(n) || 0;
}

export function budgetStatus(state, budgets = {}) {
  const { maxTokens, usedTokens = 0 } = state.budget ?? {};
  if (!maxTokens) return { usedTokens, usedPct: null, warn: false, exhausted: false };
  const usedPct = Math.round((usedTokens / maxTokens) * 100);
  return {
    usedTokens,
    usedPct,
    warn: usedPct >= (budgets.warnAtPct ?? 80),
    exhausted: !!budgets.hardLimit && usedTokens >= maxTokens,
  };
}
