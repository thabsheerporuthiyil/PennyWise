type CategoryIconProps = {
  name: string;
  categoryType: "income" | "expense";
  className?: string;
};

function iconForCategory(name: string, categoryType: CategoryIconProps["categoryType"]) {
  const normalizedName = name.toLocaleLowerCase();
  if (categoryType === "income" || /salary|income|payroll|freelance|interest|dividend|refund/.test(normalizedName)) return "wallet";
  if (/food|grocery|groceries|restaurant|dining|meal|coffee/.test(normalizedName)) return "food";
  if (/transport|travel|fuel|taxi|commute|flight|bus|train/.test(normalizedName)) return "transport";
  if (/shop|retail|clothes|clothing|market/.test(normalizedName)) return "shopping";
  if (/bill|utility|utilities|rent|subscription|payment/.test(normalizedName)) return "bill";
  if (/entertain|movie|film|music|game|hobby/.test(normalizedName)) return "entertainment";
  if (/health|medical|doctor|pharmacy|fitness/.test(normalizedName)) return "health";
  if (/home|house|housing|maintenance/.test(normalizedName)) return "home";
  if (/education|school|course|book|learning/.test(normalizedName)) return "education";
  return "other";
}

export function CategoryIcon({ name, categoryType, className = "" }: CategoryIconProps) {
  const kind = iconForCategory(name, categoryType);
  const glyphs = {
    food: <><path d="M7 3v7" /><path d="M4.5 3v4a2.5 2.5 0 0 0 5 0V3" /><path d="M7 10v11" /><path d="M16 3v18" /><path d="M16 3c2 2 3 4.5 3 7h-3" /></>,
    transport: <><path d="m5 11 1.5-4.5A2 2 0 0 1 8.4 5h7.2a2 2 0 0 1 1.9 1.5L19 11" /><path d="M4 11h16v7H4z" /><path d="M7 18v2m10-2v2" /><circle cx="7" cy="14.5" r="1" /><circle cx="17" cy="14.5" r="1" /></>,
    shopping: <><path d="M5 8h14l-1 13H6L5 8Z" /><path d="M9 9V6a3 3 0 0 1 6 0v3" /><path d="M9 13v.01M15 13v.01" /></>,
    bill: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" /><path d="M9 8h6m-6 4h6m-6 4h3" /></>,
    entertainment: <><rect x="3.5" y="5" width="17" height="14" rx="3" /><path d="m10 9 5 3-5 3V9Z" /></>,
    health: <><path d="M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7V3Z" /></>,
    home: <><path d="m3 11 9-8 9 8" /><path d="M5 10v11h14V10" /><path d="M9 21v-6h6v6" /></>,
    education: <><path d="M3 5.5A2.5 2.5 0 0 1 5.5 3H12v17H5.5A2.5 2.5 0 0 0 3 22V5.5Z" /><path d="M21 5.5A2.5 2.5 0 0 0 18.5 3H12v17h6.5A2.5 2.5 0 0 1 21 22V5.5Z" /></>,
    wallet: <><rect x="3" y="6" width="18" height="14" rx="2.5" /><path d="M3 9h15.5A2.5 2.5 0 0 1 21 11.5V15h-5a2.5 2.5 0 0 1 0-5h4" /><path d="M16 12.5h.01" /></>,
    other: <><path d="m12 3 8 7-8 11-8-11 8-7Z" /><circle cx="12" cy="10" r="1" /></>,
  };

  return (
    <span aria-hidden="true" className={`grid size-9 shrink-0 place-items-center rounded-xl ${categoryType === "income" ? "bg-ink text-white" : "bg-cloud text-ink"} ${className}`}>
      <svg className="size-[18px]" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" viewBox="0 0 24 24">{glyphs[kind]}</svg>
    </span>
  );
}
