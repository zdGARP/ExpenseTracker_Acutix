import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useExpenses, useCategories } from '../store/ExpenseContext';
import type { Expense, ReimbursementStatus, PaymentMethod, PaidBy } from '../types';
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
import { Calendar as CalendarIcon, CheckCircle, FileText, CreditCard, Paperclip, Wallet, Clock, AlertCircle } from 'lucide-react';
import Calculator from '../components/Calculator';

const AddExpense: React.FC = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const { expenses, addExpense, updateExpense } = useExpenses();
  const { categories } = useCategories();
  const isEditing = Boolean(id);

  const [date, setDate] = useState<Date>(new Date());
  const [time, setTime] = useState<Date>(new Date());
  const [reimbursedDate, setReimbursedDate] = useState<Date | null>(null);
  const [baseUnpaidStatus, setBaseUnpaidStatus] = useState<'Pending Approval' | 'Approved'>('Pending Approval');

  const [formData, setFormData] = useState<any>({
    category: categories.length > 0 ? categories[0].name : '',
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
    receipt: ''
  });

  const [success, setSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (isEditing && id) {
      const existing = expenses.find(e => e.id === id);
      if (existing) {
        const summary = getReimbursementSummary(existing);
        setBaseUnpaidStatus(existing.reimbursementStatus === 'Approved' ? 'Approved' : 'Pending Approval');
        setFormData({
          category: existing.category,
          paymentMethod: existing.paymentMethod,
          amount: existing.amount,
          employee: existing.employee,
          description: existing.description,
          vendor: existing.vendor,
          notes: existing.notes || '',
          paidBy: existing.paidBy || 'Company',
          reimbursementStatus: existing.reimbursementStatus || 'Not Applicable',
          reimbursementAmount: existing.reimbursementAmount === undefined ? '' : summary.totalReimbursement,
          reimbursementReceivedAmount: existing.paidBy === 'Employee' ? summary.receivedAmount : 0,
          receipt: existing.receipt || ''
        });
        try {
          const loadedDate = new Date(existing.date);
          setDate(loadedDate);
          setTime(loadedDate);
          if (existing.reimbursedDate) {
            setReimbursedDate(new Date(existing.reimbursedDate));
          } else {
            setReimbursedDate(null);
          }
        } catch(e) {}
      }
    }
    // Load existing record when id changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditing, id]);

  useEffect(() => {
    if (!formData.category && categories.length > 0) {
      setFormData((prev: any) => ({ ...prev, category: categories[0].name }));
    }
  }, [categories, formData.category]);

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
      setSubmitError('Please enter a valid amount.');
      return;
    }
    if (!formData.description) {
      setSubmitError('Description is required.');
      return;
    }
    if (formData.paidBy === 'Employee' && !formData.employee) {
      setSubmitError('Employee is required for reimbursements.');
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

    const expenseData: Omit<Expense, 'id'> = {
      date: finalDate.toISOString(),
      employee: formData.employee as string,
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
      receipt: formData.receipt || undefined,
    };

    setIsSubmitting(true);
    const result = isEditing && id
      ? await updateExpense({ ...expenseData, id })
      : await addExpense(expenseData);
    setIsSubmitting(false);

    if (!result.success) {
      setSubmitError(result.error || 'Failed to save expense to Supabase. Please try again.');
      return;
    }

    setSuccess(true);
    setTimeout(() => {
      setSuccess(false);
      navigate('/expenses');
    }, 1200);
  };

  return (
    <div>
      <div className="page-header flex justify-between items-start mb-6">
        <div>
          <h1 className="page-title">{isEditing ? 'Edit Expense' : 'Add Expense'}</h1>
          <p className="page-subtitle">{isEditing ? `Updating details for ${id}` : 'Record a new company expense'}</p>
        </div>
        <Calculator onUseResult={(val) => setFormData((prev: any) => ({ ...prev, amount: val, reimbursementAmount: prev.paidBy === 'Employee' ? val : prev.reimbursementAmount }))} />
      </div>

      <div className="max-w-4xl mx-auto">
        <form onSubmit={handleSubmit}>
          
          {/* SECTION A: EXPENSE DETAILS */}
          <div className="form-section">
            <div className="flex items-center gap-3 mb-6 pb-3 border-b border-[var(--border-light)]">
              <div className="w-8 h-8 rounded-full bg-[var(--primary-light)] text-[var(--primary)] flex items-center justify-center">
                <FileText size={16} />
              </div>
              <h3 className="text-lg font-semibold m-0 text-[var(--text-main)]">Expense Details</h3>
            </div>
            
            <div className="form-row mb-4">
              <div className="form-group relative">
                <label className="form-label">Expense Date</label>
                <div className="relative flex items-center">
                  <CalendarIcon className="absolute left-3 text-[var(--text-muted)] pointer-events-none z-10" size={18} />
                  <DatePicker
                    selected={date}
                    onChange={(d: Date | null) => d && setDate(d)}
                    dateFormat="dd/MM/yyyy"
                    className="form-control pl-10"
                    required
                  />
                </div>
              </div>
              <div className="form-group relative">
                <label className="form-label">Expense Time</label>
                <div className="relative flex items-center">
                  <Clock className="absolute left-3 text-[var(--text-muted)] pointer-events-none z-10" size={18} />
                  <DatePicker
                    selected={time}
                    onChange={(t: Date | null) => t && setTime(t)}
                    showTimeSelect
                    showTimeSelectOnly
                    timeIntervals={15}
                    timeCaption="Time"
                    dateFormat="hh:mm aa"
                    placeholderText="Select time"
                    className="form-control pl-10"
                    required
                  />
                </div>
              </div>
            </div>

            <div className="form-row mb-4">
              <div className="form-group">
                <label className="form-label">Employee / Submitted By</label>
                <input type="text" name="employee" className="form-control" value={formData.employee} onChange={handleChange} placeholder="e.g. Abinav" required />
              </div>
              <div className="form-group">
                <label className="form-label">Category</label>
                <select name="category" className="form-control" value={formData.category} onChange={handleChange} required>
                  {categories.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                </select>
              </div>
            </div>

            <div className="form-row mb-4">
              <div className="form-group w-full" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Description</label>
                <input type="text" name="description" className="form-control" value={formData.description} onChange={handleChange} placeholder="Printing documents for company meeting" required />
              </div>
            </div>

            <div className="form-row mb-2">
              <div className="form-group">
                <label className="form-label text-lg font-semibold text-[var(--text-main)]">Total Amount (₹)</label>
                <input 
                  type="number" 
                  name="amount" 
                  className="form-control text-lg font-semibold" 
                  value={formData.amount} 
                  onChange={handleChange} 
                  onWheel={(e) => (e.target as HTMLInputElement).blur()}
                  min="0" 
                  step="0.01" 
                  required 
                />
                <p className="text-xs text-[var(--text-muted)] mt-1">This is the TOTAL COMPANY EXPENSE.</p>
              </div>
            </div>
          </div>

          {/* SECTION B: PAYMENT DETAILS */}
          <div className="form-section">
            <div className="flex items-center gap-3 mb-6 pb-3 border-b border-[var(--border-light)]">
              <div className="w-8 h-8 rounded-full bg-[var(--pastel-teal)] text-teal-700 flex items-center justify-center">
                <CreditCard size={16} />
              </div>
              <h3 className="text-lg font-semibold m-0 text-[var(--text-main)]">Payment Details</h3>
            </div>
            
            <div className="form-row mb-4">
              <div className="form-group">
                <label className="form-label">Vendor / Merchant</label>
                <input type="text" name="vendor" className="form-control" value={formData.vendor} onChange={handleChange} placeholder="e.g. Sunshine Printers" required />
              </div>
              <div className="form-group">
                <label className="form-label">Payment Method</label>
                <select name="paymentMethod" className="form-control" value={formData.paymentMethod} onChange={handleChange}>
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Credit Card">Credit Card</option>
                  <option value="Debit Card">Debit Card</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Other">Other</option>
                </select>
              </div>
            </div>

            <div className="form-row mb-2">
              <div className="form-group">
                <label className="form-label">Paid By</label>
                <select name="paidBy" className="form-control font-medium text-[var(--info-text)] bg-[var(--info-bg)]" value={formData.paidBy} onChange={handleChange}>
                  <option value="Company">Company</option>
                  <option value="Employee">Employee</option>
                </select>
                <p className="text-xs text-[var(--text-muted)] mt-1">Whose money was actually used to pay the vendor?</p>
              </div>
            </div>
          </div>

          {/* SECTION C: REIMBURSEMENT */}
          <div className="form-section">
            <div className="flex items-center gap-3 mb-6 pb-3 border-b border-[var(--border-light)]">
              <div className="w-8 h-8 rounded-full bg-[var(--pastel-coral)] text-orange-700 flex items-center justify-center">
                <Wallet size={16} />
              </div>
              <h3 className="text-lg font-semibold m-0 text-[var(--text-main)]">Reimbursement</h3>
            </div>

            {formData.paidBy === 'Company' ? (
              <div className="form-row mb-2">
                <div className="form-group">
                  <label className="form-label text-[var(--text-secondary)]">Reimbursement Status</label>
                  <input type="text" className="form-control bg-[var(--surface-hover)] text-[var(--text-muted)] border-transparent" value="Not Applicable" disabled />
                  <p className="text-xs text-[var(--text-muted)] mt-2">The company paid this expense directly.</p>
                </div>
              </div>
            ) : (
              <>
                <div className="form-row mb-4">
                  <div className="form-group">
                    <label className="form-label">Employee</label>
                    <input type="text" className="form-control bg-[var(--surface-hover)] text-[var(--text-secondary)]" value={formData.employee} readOnly title="Matches Submitted By" />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Reimbursement Status</label>
                    <select name="reimbursementStatus" className="form-control" value={formData.reimbursementStatus} onChange={handleChange}>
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
                      className="form-control font-medium"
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
                      className="form-control font-semibold"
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
                      className={`form-control font-bold bg-[var(--surface-hover)] cursor-not-allowed ${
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
                  <div className="form-row mb-2">
                    <div className="form-group relative mb-0">
                      <label className="form-label">Reimbursed Date</label>
                      <div className="relative flex items-center">
                        <CalendarIcon className="absolute left-3 text-[var(--text-muted)] pointer-events-none z-10" size={18} />
                        <DatePicker
                          selected={reimbursedDate || new Date()}
                          onChange={(d: Date | null) => d && setReimbursedDate(d)}
                          dateFormat="dd/MM/yyyy"
                          className="form-control pl-10"
                          required
                        />
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* SECTION D: ADDITIONAL INFORMATION */}
          <div className="form-section">
            <div className="flex items-center gap-3 mb-6 pb-3 border-b border-[var(--border-light)]">
              <div className="w-8 h-8 rounded-full bg-[var(--pastel-purple)] text-purple-700 flex items-center justify-center">
                <Paperclip size={16} />
              </div>
              <h3 className="text-lg font-semibold m-0 text-[var(--text-main)]">Additional Information</h3>
            </div>
            
            <div className="form-group mb-4">
              <label className="form-label">Notes (Optional)</label>
              <textarea name="notes" className="form-control" value={formData.notes} onChange={handleChange} rows={2} placeholder="Manager requested printed copies for client meeting."></textarea>
            </div>
            
            <div className="form-group mb-2">
              <label className="form-label">Receipt / Invoice</label>
              <div className="p-8 border-2 border-dashed border-[var(--border-color)] rounded-2xl text-center bg-[var(--surface-hover)] transition-colors hover:bg-[var(--border-light)] cursor-pointer relative">
                 <p className="text-[var(--text-secondary)] font-medium mb-1">
                   {formData.receipt ? `Selected File: ${formData.receipt}` : 'Drag and drop file here, or click to upload'}
                 </p>
                 <p className="text-xs text-[var(--text-muted)]">Supported formats: JPG, PNG, PDF up to 5MB</p>
                 <input 
                   type="file" 
                   className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" 
                   onChange={(e) => {
                     const file = e.target.files?.[0];
                     if (file) {
                       setFormData((prev: any) => ({ ...prev, receipt: file.name }));
                     }
                   }}
                 />
              </div>
            </div>
          </div>

          {submitError && (
            <div className="mb-4 p-3 rounded-lg bg-[var(--danger-bg)] text-[var(--danger-text)] text-sm font-medium flex items-center gap-2 border border-[var(--danger)]/30">
              <AlertCircle size={16} className="shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          <div className="flex justify-between items-center mt-6 mb-8">
            <div>
              {success && (
                <div className="flex items-center gap-2 text-sm text-[var(--success-text)] bg-[var(--success-bg)] px-4 py-2 rounded-md font-medium shadow-sm">
                  <CheckCircle size={18} /> {isEditing ? 'Expense updated successfully!' : 'Expense saved successfully!'}
                </div>
              )}
            </div>
            <div className="flex gap-4">
              <button type="button" className="btn btn-secondary" onClick={() => navigate('/expenses')} disabled={isSubmitting}>Cancel</button>
              <button type="submit" className="btn btn-primary px-8 disabled:opacity-60" disabled={isSubmitting || Boolean(validationError)}>
                {isSubmitting ? 'Saving...' : isEditing ? 'Save Changes' : 'Add Expense'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

export default AddExpense;
