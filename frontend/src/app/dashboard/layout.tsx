import type { ReactNode } from "react";

import { FinanceShell } from "@/components/finance/finance-shell";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return <FinanceShell>{children}</FinanceShell>;
}
