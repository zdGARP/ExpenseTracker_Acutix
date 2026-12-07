import React, { useState, useEffect, useMemo } from 'react';
import { useExpenses, useCategories } from '../store/ExpenseContext';
import type { Expense, PaymentMethod, ReimbursementStatus, PaidBy } from '../types';
import { formatCurrency } from '../utils/formatters';
import {
  getReimbursementSummary,
  parseAmountInput,
  roundCurrency,
  validateReimbursementAmounts,
  deriveReimbursementStatus,
  formatLocalYMD,
} from '../utils/reimbursement';
import DatePicker from 'react-datepicker';
import 'react-datepicker/dist/react-datepicker.css';
import { X, CalendarIcon, Wallet, CreditCard, FileText, Clock, AlertCircle } from 'lucide-react';

interface EditExpenseModalProps {
  expenseId: string | null;
  onClose: () => void;
  onSuccess: (message?: string) => void;
}

const EditExpenseModal: React.FC<EditExpenseModalProps> = ({ expenseId, onClose, onSuccess }) => {
  const { expenses, updateExpense } = useExpenses();
  const { categories } = useCategories();
  
  const [date, setDate] = useState<Date>(new Date());
  const [time, setTime] = useState<Date>(new Date());
  const [reimbursedDate, setReimbursedDate] = useState<Date | null>(null);
  const [baseUnpaidStatus, setBaseUnpaidStatus] = useState<'Pending Approval' | 'Approved'>('Pending Approval');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [formData, setFormData] = useState<any>({
    category: '',
    paymentMethod: 'UPI',
    amount: '',
    employee: '',
    description: '',
    vendor: '',
    notes: '',
    paidBy: 'Company',
    reimbursementStatus: 'Not Applicable',
    reimbursementAmount: '',
    reimbursementReceivedAmount: '0',
    receipt: undefined as string | undefined,
    department: undefined as string | undefined,
  });

  useEffect(() => {
    if (expenseId) {
      const exp = expenses.find(e => e.id === expenseId);
      if (exp) {
        const summary = getReimbursementSummary(exp);
        const initialBase: 'Pending Approval' | 'Approved' =
          exp.reimbursementStatus === 'Approved' ? 'Approved' : 'Pending Approval';
        setBaseUnpaidStatus(initialBase);
        setSubmitError(null);
        setIsSubmitting(false);

        setFormData({
          category: exp.category,
          paymentMethod: exp.paymentMethod,
          amount: exp.amount,
          employee: exp.employee,
          description: exp.description,
          vendor: exp.vendor,
          notes: exp.notes || '',
          paidBy: exp.paidBy || 'Company',
          reimbursementStatus: exp.reimbursementStatus || 'Not Applicable',
          reimbursementAmount: exp.reimbursementAmount === undefined ? '' : summary.totalReimbursement,
          reimbursementReceivedAmount: exp.paidBy === 'Employee' ? summary.receivedAmount : 0,
          receipt: exp.receipt,
          department: exp.department,
        });
        try {
          const loadedDate = new Date(exp.date);
          setDate(loadedDate);
          setTime(loadedDate);
          if (exp.reimbursedDate) {
            setReimbursedDate(new Date(exp.reimbursedDate));
          } else {
            setReimbursedDate(null);
          }
        } catch (e) {}
      }
    }
    // Load when modal opens for an expenseId so in-progress edits aren't overwritten
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expenseId]);

  const totalReimbursement = useMemo(
    () => (formData.paidBy === 'Employee' ? Math.max(0, parseAmountInput(formData.reimbursementAmount)) : 0),
    [formData.paidBy, formData.reimbursementAmount]
  );

  const receivedAmount = useMemo(
    () => (formData.paidBy === 'Employee' ? parseAmountInput(formData.reimbursementReceivedAmount) : 0),
    [formData.paidBy, formData.reimbursementReceivedAmount]
  );

  const validationError = useMemo(() => {
    if (formData.paidBy !== 'Employee' || formData.reimbursementStatus === 'Rejected') return null;
    return validateReimbursementAmounts(formData.reimbursementAmount, formData.reimbursementReceivedAmount);
  }, [formData.paidBy, formData.reimbursementStatus, formData.reimbursementAmount, formData.reimbursementReceivedAmount]);

  const remainingAmountOwed = useMemo(() => {
    if (formData.paidBy !== 'Employee' || formData.reimbursementStatus === 'Rejected') return 0;
    const clampedReceived = Math.min(totalReimbursement, Math.max(0, receivedAmount));
    return roundCurrency(Math.max(0, totalReimbursement - clampedReceived));
  }, [formData.paidBy, formData.reimbursementStatus, totalReimbursement, receivedAmount]);

  if (!expenseId) return null;

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setSubmitError(null);

    setFormData((prev: any) => {
      let parsedValue: any = value;
      if (name === 'amount' || name === 'reimbursementAmount' || name === 'reimbursementReceivedAmount') {
        parsedValue = value === '' ? '' : Number(value);
      }

      const newData = { ...prev, [name]: parsedValue };

      if (name === 'paidBy') {
        if (value === 'Company') {
          newData.reimbursementStatus = 'Not Applicable';
          newData.reimbursementAmount = '';
          newData.reimbursementReceivedAmount = 0;
        } else {
          setBaseUnpaidStatus('Pending Approval');
          newData.reimbursementStatus = 'Pending Approval';
          newData.reimbursementAmount = newData.amount === '' ? '' : newData.amount;
          newData.reimbursementReceivedAmount = 0;
        }
        return newData;
      }

      if (name === 'reimbursementStatus') {
        const nextStatus = value as ReimbursementStatus;
        if (nextStatus === 'Pending Approval' || nextStatus === 'Approved') {
          setBaseUnpaidStatus(nextStatus);
          // Reset received amount when explicitly reverting to unpaid status
          newData.reimbursementReceivedAmount = 0;
          newData.reimbursementStatus = nextStatus;
        } else if (nextStatus === 'Reimbursed') {
          const total = parseAmountInput(newData.reimbursementAmount);
          newData.reimbursementReceivedAmount = total;
          newData.reimbursementStatus = 'Reimbursed';
          if (!reimbursedDate) setReimbursedDate(new Date());
        } else if (nextStatus === 'Partially Reimbursed') {
          newData.reimbursementStatus = 'Partially Reimbursed';
          if (!reimbursedDate && parseAmountInput(newData.reimbursementReceivedAmount) > 0) {
            setReimbursedDate(new Date());
          }
        } else if (nextStatus === 'Rejected') {
          newData.reimbursementStatus = 'Rejected';
        }
        return newData;
      }

      if (name === 'reimbursementReceivedAmount' || name === 'reimbursementAmount') {
        if (newData.paidBy === 'Employee' && newData.reimbursementStatus !== 'Rejected') {
          const nextTotal = parseAmountInput(newData.reimbursementAmount);
          const nextReceived = parseAmountInput(newData.reimbursementReceivedAmount);
          const err = validateReimbursementAmounts(newData.reimbursementAmount, newData.reimbursementReceivedAmount);
          if (!err) {
            const derived = deriveReimbursementStatus({
              paidBy: newData.paidBy as PaidBy,
              currentStatus: newData.reimbursementStatus as ReimbursementStatus,
              baseUnpaidStatus,
              totalReimbursement: nextTotal,
              receivedAmount: nextReceived,
            });
            newData.reimbursementStatus = derived;
            if ((derived === 'Reimbursed' || derived === 'Partially Reimbursed') && !reimbursedDate) {
              setReimbursedDate(new Date());
            }
          }
        }
      }

      return newData;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setSubmitError(null);

    if (formData.amount === '' || formData.amount <= 0) {
      setSubmitError('Please enter a valid total expense amount.');
      return;
    }
    if (!formData.description) {
      setSubmitError('Description is required.');
      return;
    }
    if (formData.paidBy === 'Employee' && !formData.employee) {
      setSubmitError('Employee is required for employee-paid expenses.');
      return;
    }
    if (validationError) {
      setSubmitError(validationError);
      return;
    }

    const finalDate = new Date(date);
    finalDate.setHours(time.getHours(), time.getMinutes(), 0, 0);

    const isEmployee = formData.paidBy === 'Employee';
    const finalTotal = isEmployee ? roundCurrency(Math.max(0, parseAmountInput(formData.reimbursementAmount))) : undefined;
    const rawReceived = isEmployee ? roundCurrency(Math.max(0, parseAmountInput(formData.reimbursementReceivedAmount))) : 0;
    const finalStatus: ReimbursementStatus = isEmployee
      ? deriveReimbursementStatus({
          paidBy: 'Employee',
          currentStatus: formData.reimbursementStatus as ReimbursementStatus,
          baseUnpaidStatus,
          totalReimbursement: finalTotal || 0,
          receivedAmount: formData.reimbursementStatus === 'Rejected' ? 0 : rawReceived,
        })
      : 'Not Applicable';

    const finalReceived = isEmployee
      ? (finalStatus === 'Rejected' ? 0 : roundCurrency(Math.min(finalTotal || 0, rawReceived)))
      : 0;

    let rDateString: string | undefined = undefined;
    if (isEmployee && (finalStatus === 'Reimbursed' || (finalStatus === 'Partially Reimbursed' && finalReceived > 0))) {
      rDateString = formatLocalYMD(reimbursedDate || new Date());
    }

    const updatedExpense: Expense = {
      id: expenseId,
      date: finalDate.toISOString(),
      employee: formData.employee as string,
      department: formData.department,
      category: formData.category as string,
      description: formData.description as string,
      vendor: formData.vendor as string,
      paymentMethod: formData.paymentMethod as PaymentMethod,
      amount: Number(formData.amount),
      paidBy: formData.paidBy as PaidBy,
      reimbursementStatus: finalStatus,
      reimbursementAmount: finalTotal,
      reimbursementReceivedAmount: finalReceived,
      reimbursedDate: rDateString,
      notes: formData.notes,
      receipt: formData.receipt,
    };

    setIsSubmitting(true);
    const result = await updateExpense(updatedExpense);
    setIsSubmitting(false);

    if (!result.success) {
      setSubmitError(result.error || 'Failed to update expense in Supabase. Please try again.');
      return;
    }

    const toastText =
      finalStatus === 'Partially Reimbursed'
        ? 'Partial reimbursement saved successfully.'
        : finalStatus === 'Reimbursed'
        ? 'Expense marked as reimbursed successfully.'
        : 'Expense updated successfully.';

    onSuccess(toastText);
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 animate-in fade-in duration-200 p-4">
      <div className="bg-[var(--surface-color)] rounded-[var(--radius-lg)] shadow-[var(--shadow-lg)] w-full max-w-2xl max-h-[90vh] flex flex-col border border-[var(--border-color)]">
        
        <div className="px-6 py-4 border-b border-[var(--border-color)] flex justify-between items-center bg-[var(--surface-accent)] rounded-t-[var(--radius-lg)] shrink-0">
          <div>
            <h3 className="text-lg font-bold text-[var(--text-main)]">Edit Expense</h3>
            <p className="text-xs text-[var(--text-secondary)] font-mono">{expenseId}</p>
          </div>
          <button onClick={onClose} disabled={isSubmitting} className="p-2 hover:bg-[var(--surface-hover)] rounded-full transition-colors text-[var(--text-secondary)] disabled:opacity-50">
            <X size={20} />
          </button>
        </div>

        <div className="p-6 overflow-y-auto">
          <form id="edit-expense-form" onSubmit={handleSubmit}>
            
            <div className="mb-6 pb-6 border-b border-[var(--border-light)]">
              <div className="flex items-center gap-2 mb-4">
                <FileText size={16} className="text-[var(--primary)]" />
                <h4 className="font-semibold text-[var(--text-main)]">Expense Details</h4>
              </div>
              <div className="grid grid-cols-2 gap-4 mb-4">
                <div className="form-group relative">
                  <label className="form-label">Expense Date</label>
                  <div className="relative flex items-center">
                    <CalendarIcon className="absolute left-3 text-[var(--text-muted)] pointer-events-none z-10" size={16} />
                    <DatePicker selected={date} onChange={(d: Date | null) => d && setDate(d)} dateFormat="dd/MM/yyyy" className="form-control pl-9 text-sm" required />
                  </div>
                </div>
                <div className="form-group relative">
                  <label className="form-label">Expense Time</label>
                  <div className="relative flex items-center">
                    <Clock className="absolute left-3 text-[var(--text-muted)] pointer-events-none z-10" size={16} />
                    <DatePicker
                      selected={time}
                      onChange={(t: Date | null) => t && setTime(t)}
                      showTimeSelect
                      showTimeSelectOnly
                      timeIntervals={15}
                      timeCaption="Time"
                      dateFormat="hh:mm aa"
                      placeholderText="Select time"
                      className="form-control pl-9 text-sm"
                      required
                    />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4 mb-4">
                <div className="form-group">
                  <label className="form-label">Submitted By</label>
                  <input type="text" name="employee" className="form-control text-sm" value={formData.employee} onChange={handleChange} required />
                </div>
                <div className="form-group">
                  <label className="form-label">Category</label>
                  <select name="category" className="form-control text-sm" value={formData.category} onChange={handleChange} required>
                    {categories.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4 mb-4">
                <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                  <label className="form-label">Total Amount (₹)</label>
                  <input type="number" name="amount" className="form-control text-sm font-semibold" value={formData.amount} onChange={handleChange} onWheel={(e) => (e.target as HTMLInputElement).blur()} min="0" step="0.01" required />
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">Description</label>
                <input type="text" name="description" className="form-control text-sm" value={formData.description} onChange={handleChange} required />
              </div>
            </div>

            <div className="mb-6 pb-6 border-b border-[var(--border-light)]">
              <div className="flex items-center gap-2 mb-4">
                <CreditCard size={16} className="text-teal-600" />
                <h4 className="font-semibold text-[var(--text-main)]">Payment Details</h4>
              </div>
              <div className="grid grid-cols-2 gap-4 mb-4">
                <div className="form-group">
                  <label className="form-label">Vendor</label>
                  <input type="text" name="vendor" className="form-control text-sm" value={formData.vendor} onChange={handleChange} required />
                </div>
                <div className="form-group">
                  <label className="form-label">Payment Method</label>
                  <select name="paymentMethod" className="form-control text-sm" value={formData.paymentMethod} onChange={handleChange}>
                    <option value="Cash">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="Credit Card">Credit Card</option>
                    <option value="Debit Card">Debit Card</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">Paid By</label>
                <select name="paidBy" className="form-control text-sm font-medium text-[var(--info-text)] bg-[var(--info-bg)]" value={formData.paidBy} onChange={handleChange}>
                  <option value="Company">Company</option>
                  <option value="Employee">Employee</option>
                </select>
              </div>
            </div>

            <div className="mb-6 pb-6 border-b border-[var(--border-light)]">
              <div className="flex items-center gap-2 mb-4">
                <Wallet size={16} className="text-orange-600" />
                <h4 className="font-semibold text-[var(--text-main)]">Reimbursement</h4>
              </div>
              
              {formData.paidBy === 'Company' ? (
                <div className="form-group">
                  <label className="form-label text-[var(--text-secondary)]">Reimbursement Status</label>
                  <input type="text" className="form-control text-sm bg-[var(--surface-hover)] text-[var(--text-muted)] border-transparent" value="Not Applicable" disabled />
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-4 mb-4">
                    <div className="form-group">
                      <label className="form-label">Employee</label>
                      <input type="text" className="form-control text-sm bg-[var(--surface-hover)] text-[var(--text-secondary)]" value={formData.employee} readOnly />
                    </div>
                    <div className="form-group">
                      <label className="form-label">Status</label>
                      <select name="reimbursementStatus" className="form-control text-sm" value={formData.reimbursementStatus} onChange={handleChange}>
                        <option value="Pending Approval">Pending Approval</option>
                        <option value="Approved">Approved</option>
                        <option value="Partially Reimbursed">Partially Reimbursed</option>
                        <option value="Reimbursed">Reimbursed</option>
                        <option value="Rejected">Rejected</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
                    <div className="form-group mb-0">
                      <label className="form-label">Total Reimbursement Amount (₹)</label>
                      <input
                        type="number"
                        name="reimbursementAmount"
                        className="form-control text-sm font-medium"
                        value={formData.reimbursementAmount}
                        onChange={handleChange}
                        onWheel={(e) => (e.target as HTMLInputElement).blur()}
                        min="0"
                        step="0.01"
                      />
                    </div>

                    <div className="form-group mb-0">
                      <label className="form-label">Amount Already Received (₹)</label>
                      <input
                        type="number"
                        name="reimbursementReceivedAmount"
                        className="form-control text-sm font-semibold"
                        value={formData.reimbursementReceivedAmount}
                        onChange={handleChange}
                        onWheel={(e) => (e.target as HTMLInputElement).blur()}
                        min="0"
                        max={totalReimbursement > 0 ? totalReimbursement : undefined}
                        step="0.01"
                        placeholder="0.00"
                        disabled={formData.reimbursementStatus === 'Rejected'}
                      />
                    </div>

                    <div className="form-group mb-0">
                      <label className="form-label">Remaining Amount Owed (₹)</label>
                      <input
                        type="text"
                        className={`form-control text-sm font-bold bg-[var(--surface-hover)] cursor-not-allowed ${
                          remainingAmountOwed > 0
                            ? 'text-orange-600 dark:text-orange-400'
                            : 'text-[var(--success-text)]'
                        }`}
                        value={formatCurrency(remainingAmountOwed)}
                        readOnly
                        tabIndex={-1}
                      />
                    </div>
                  </div>

                  {validationError && (
                    <div className="mb-4 p-3 rounded-lg bg-[var(--danger-bg)] text-[var(--danger-text)] text-xs font-medium flex items-center gap-2 border border-[var(--danger)]/30">
                      <AlertCircle size={15} className="shrink-0" />
                      <span>{validationError}</span>
                    </div>
                  )}

                  {(formData.reimbursementStatus === 'Reimbursed' ||
                    (formData.reimbursementStatus === 'Partially Reimbursed' && receivedAmount > 0)) && (
                    <div className="grid grid-cols-2 gap-4">
                      <div className="form-group relative mb-0">
                        <label className="form-label">Reimbursed Date</label>
                        <div className="relative flex items-center">
                          <CalendarIcon className="absolute left-3 text-[var(--text-muted)] pointer-events-none z-10" size={16} />
                          <DatePicker selected={reimbursedDate || new Date()} onChange={(d: Date | null) => d && setReimbursedDate(d)} dateFormat="dd/MM/yyyy" className="form-control pl-9 text-sm" required />
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="form-group">
              <label className="form-label">Notes (Optional)</label>
              <textarea name="notes" className="form-control text-sm" value={formData.notes} onChange={handleChange} rows={2}></textarea>
            </div>

            {submitError && (
              <div className="mt-4 p-3 rounded-lg bg-[var(--danger-bg)] text-[var(--danger-text)] text-sm font-medium flex items-center gap-2 border border-[var(--danger)]/30">
                <AlertCircle size={16} className="shrink-0" />
                <span>{submitError}</span>
              </div>
            )}
            
          </form>
        </div>

        <div className="px-6 py-4 border-t border-[var(--border-color)] flex justify-end gap-3 bg-[var(--surface-color)] shrink-0 rounded-b-[var(--radius-lg)]">
          <button type="button" className="btn btn-secondary px-5" onClick={onClose} disabled={isSubmitting}>Cancel</button>
          <button type="submit" form="edit-expense-form" className="btn btn-primary px-6 shadow-sm disabled:opacity-60" disabled={isSubmitting || Boolean(validationError)}>
            {isSubmitting ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default EditExpenseModal;
