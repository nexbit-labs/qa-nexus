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

// --- Atomic reservation: reserve the estimate before an agent starts, reconcile with measured usage after.
// JS is single-threaded, so these sync functions are the atomic section; callers must not await between check and reserve.
/** chars/4 * 1.3: used only when a provider reports no usage. */
export const estimateTokens = (...texts) => Math.ceil((texts.reduce((n, t) => n + String(t ?? '').length, 0) / 4) * 1.3);

/** @returns {'ok'|'wait'|'exhausted'|'unlimited'} ok = reserved; wait = in-flight reservations may free room; exhausted = BLOCK */
export function reserve(state, budgets = {}, est = budgets.perAgentTokens ?? 0) {
  state.budget ??= { maxTokens: null, usedTokens: 0 };
  const b = state.budget;
  if (!b.maxTokens || !budgets.hardLimit) { b.reservedTokens = (b.reservedTokens ?? 0) + est; return 'unlimited'; }
  if ((b.usedTokens ?? 0) + est > b.maxTokens) return 'exhausted';
  if ((b.usedTokens ?? 0) + (b.reservedTokens ?? 0) + est > b.maxTokens) return 'wait';
  b.reservedTokens = (b.reservedTokens ?? 0) + est;
  return 'ok';
}

/** Drop the reservation and book what was really used. */
export function reconcile(state, est, actual) {
  const b = (state.budget ??= { maxTokens: null, usedTokens: 0 });
  b.reservedTokens = Math.max(0, (b.reservedTokens ?? 0) - est);
  b.usedTokens = (b.usedTokens ?? 0) + (Number(actual) || 0);
}
