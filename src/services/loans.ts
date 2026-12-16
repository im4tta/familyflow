import type { Loan, LoanPayment } from '@shared/loans';
import { request } from './api';

/** Every loan and every payment. Each change answers with the whole document. */
export interface LoansDoc {
  loans: Loan[];
  payments: LoanPayment[];
}

const one = (id: string) => `/loans/${encodeURIComponent(id)}`;
const pay = (loanId: string, id: string) => `${one(loanId)}/payments/${encodeURIComponent(id)}`;

export const fetchLoans = () => request<LoansDoc>('GET', '/loans');
export const saveLoan = (loan: Loan) => request<LoansDoc>('PUT', one(loan.id), loan);
export const deleteLoan = (id: string) => request<LoansDoc>('DELETE', one(id));
export const savePayment = (p: LoanPayment) => request<LoansDoc>('PUT', pay(p.loanId, p.id), p);
export const deletePayment = (loanId: string, id: string) => request<LoansDoc>('DELETE', pay(loanId, id));
