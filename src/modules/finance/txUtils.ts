import { importHash } from '@/domain/finance';
import type { Transaction } from '@/data/types';

/** Normalizes a transaction draft before saving: drops fields that don't apply to its kind. */
export function normalizeTxDraft(data: Record<string, unknown>): Record<string, unknown> {
  const d = { ...data };
  if (d.kind === 'transfer') delete d.categoryId;
  else delete d.toAccountId;
  if (d.kind === 'adjustment') delete d.categoryId;
  if (typeof d.amount === 'number' && d.kind !== 'adjustment') d.amount = Math.abs(d.amount);
  d.importHash = importHash(d as unknown as Transaction);
  return d;
}
