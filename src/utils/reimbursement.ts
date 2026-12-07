import type { Expense, PaidBy, ReimbursementStatus } from '../types';

/**
 * Safely round a number to 2 decimal places for INR currency arithmetic.
 * Never returns NaN or Infinity.
 */
export const roundCurrency = (value: unknown): number => {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
};

/**
 * Parse a numeric input value (allowing empty string to safely behave as 0).
 */
export const parseAmountInput = (value: unknown): number => {
  if (value === '' || value === null || value === undefined) return 0;
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return roundCurrency(num);
};

export interface ReimbursementSummary {
  totalReimbursement: number;
  receivedAmount: number;
  remainingOwed: number;
}

/**
 * Compute consistent total reimbursement, cumulative received amount,
 * and remaining amount owed for any expense record.
 */
export const getReimbursementSummary = (
  exp: Pick<Expense, 'paidBy' | 'amount' | 'reimbursementStatus' | 'reimbursementAmount' | 'reimbursementReceivedAmount'>
): ReimbursementSummary => {
  if (exp.paidBy !== 'Employee' || exp.reimbursementStatus === 'Not Applicable') {
    return { totalReimbursement: 0, receivedAmount: 0, remainingOwed: 0 };
  }

  const rawTotal =
    exp.reimbursementAmount !== undefined && exp.reimbursementAmount !== null
      ? Number(exp.reimbursementAmount)
      : 0;
  const totalReimbursement = roundCurrency(Math.max(0, Number.isFinite(rawTotal) ? rawTotal : 0));

  let receivedAmount = 0;
  const hasExplicitReceived =
    exp.reimbursementReceivedAmount !== undefined &&
    exp.reimbursementReceivedAmount !== null &&
    Number.isFinite(Number(exp.reimbursementReceivedAmount));

  if (exp.reimbursementStatus === 'Reimbursed') {
    if (hasExplicitReceived && Number(exp.reimbursementReceivedAmount) > 0) {
      receivedAmount = roundCurrency(Math.min(totalReimbursement, Math.max(0, Number(exp.reimbursementReceivedAmount))));
    } else {
      // Backwards compatibility for historical 'Reimbursed' records before received column existed
      receivedAmount = totalReimbursement;
    }
  } else {
    const rawReceived = hasExplicitReceived ? Number(exp.reimbursementReceivedAmount) : 0;
    receivedAmount = roundCurrency(Math.min(totalReimbursement, Math.max(0, rawReceived)));
  }

  let remainingOwed = 0;
  if (exp.reimbursementStatus !== 'Rejected' && exp.reimbursementStatus !== 'Reimbursed') {
    remainingOwed = roundCurrency(Math.max(0, totalReimbursement - receivedAmount));
  }

  return {
    totalReimbursement,
    receivedAmount,
    remainingOwed,
  };
};

/**
 * Validate received amount against total reimbursement amount.
 * Returns null when valid, or an error string when invalid.
 */
export const validateReimbursementAmounts = (
  totalInput: unknown,
  receivedInput: unknown
): string | null => {
  const totalRaw = totalInput === '' || totalInput === null || totalInput === undefined ? 0 : Number(totalInput);
  if (!Number.isFinite(totalRaw) || totalRaw < 0) {
    return 'Total reimbursement amount cannot be negative.';
  }

  if (receivedInput === '' || receivedInput === null || receivedInput === undefined) {
    return null; // Empty received amount safely behaves as ₹0
  }

  const receivedRaw = Number(receivedInput);
  if (!Number.isFinite(receivedRaw)) {
    return 'Please enter a valid amount already received.';
  }

  if (receivedRaw < 0) {
    return 'Amount already received cannot be negative.';
  }

  if (roundCurrency(receivedRaw) > roundCurrency(totalRaw)) {
    return 'Amount already received cannot exceed the total reimbursement amount.';
  }

  return null;
};

/**
 * Automatically determine the reimbursement status based on amounts and existing workflow.
 * - Never auto-approves a Pending Approval expense when received is 0.
 * - Preserves Rejected status.
 * - Sets Partially Reimbursed when 0 < received < total.
 * - Sets Reimbursed when received >= total and total > 0.
 */
export const deriveReimbursementStatus = (params: {
  paidBy: PaidBy;
  currentStatus: ReimbursementStatus;
  baseUnpaidStatus?: 'Pending Approval' | 'Approved';
  totalReimbursement: number;
  receivedAmount: number;
}): ReimbursementStatus => {
  const { paidBy, currentStatus, baseUnpaidStatus = 'Pending Approval', totalReimbursement, receivedAmount } = params;

  if (paidBy === 'Company') {
    return 'Not Applicable';
  }

  if (currentStatus === 'Rejected') {
    return 'Rejected';
  }

  const total = roundCurrency(Math.max(0, totalReimbursement));
  const received = roundCurrency(Math.min(total, Math.max(0, receivedAmount)));
  const remaining = roundCurrency(Math.max(0, total - received));

  if (total === 0) {
    if (currentStatus === 'Approved') return 'Approved';
    if (currentStatus === 'Pending Approval') return 'Pending Approval';
    return baseUnpaidStatus;
  }

  if (received === 0 && remaining > 0) {
    if (currentStatus === 'Approved') return 'Approved';
    if (currentStatus === 'Pending Approval') return 'Pending Approval';
    return baseUnpaidStatus;
  }

  if (received > 0 && remaining > 0) {
    return 'Partially Reimbursed';
  }

  return 'Reimbursed';
};

/**
 * Determine whether the quick mark-as-reimbursed button should be shown for an expense.
 */
export const canQuickReimburse = (exp: Expense): boolean => {
  if (exp.paidBy !== 'Employee') return false;
  if (
    exp.reimbursementStatus === 'Rejected' ||
    exp.reimbursementStatus === 'Reimbursed' ||
    exp.reimbursementStatus === 'Not Applicable'
  ) {
    return false;
  }
  const { remainingOwed } = getReimbursementSummary(exp);
  return remainingOwed > 0;
};

/**
 * Format a Date object as local YYYY-MM-DD.
 */
export const formatLocalYMD = (d: Date = new Date()): string => {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Build the updated Expense payload for the quick checkmark reimbursement action.
 * Adds the remaining balance to the cumulative received amount without creating duplicate entries
 * or modifying original expense amount or ID.
 */
export const buildFullReimbursementUpdate = (exp: Expense, now: Date = new Date()): Expense => {
  const { totalReimbursement, receivedAmount, remainingOwed } = getReimbursementSummary(exp);
  const updatedReceived = roundCurrency(Math.min(totalReimbursement, receivedAmount + remainingOwed));

  return {
    ...exp,
    reimbursementAmount: totalReimbursement,
    reimbursementReceivedAmount: updatedReceived,
    reimbursementStatus: 'Reimbursed',
    reimbursedDate: formatLocalYMD(now),
  };
};
