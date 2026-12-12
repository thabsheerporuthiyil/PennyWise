export type DebtDirection = "owed_to_me" | "i_owe";
export type DebtStatus = "open" | "partially_settled" | "settled";

export type Debt = {
  id: string;
  person_name: string;
  direction: DebtDirection;
  amount: string;
  paid_amount: string;
  remaining_amount: string;
  currency: string;
  debt_date: string;
  due_date: string | null;
  description: string | null;
  notes: string | null;
  status: DebtStatus;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
};

export type DebtPayment = {
  id: string;
  debt_id: string;
  amount: string;
  payment_date: string;
  note: string | null;
  is_voided: boolean;
  voided_at: string | null;
  created_at: string;
};

export type DebtDetail = Debt & { payments: DebtPayment[] };
export type DebtPage = { items: Debt[]; total: number; limit: number; offset: number };
export type DebtSummary = {
  currencies: { currency: string; owed_to_me: string; i_owe: string }[];
};
