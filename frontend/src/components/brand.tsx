import type { HTMLAttributes } from "react";

type BrandMarkProps = HTMLAttributes<HTMLSpanElement> & {
  size?: "small" | "medium" | "large";
};

const markSizes = {
  small: "size-7 rounded-[0.45rem]",
  medium: "size-9 rounded-[0.65rem]",
  large: "size-14 rounded-[0.85rem]",
};

export function BrandMark({ className = "", size = "medium", ...props }: BrandMarkProps) {
  return (
    <span aria-hidden="true" className={`inline-grid shrink-0 place-items-center bg-[#111214] ${markSizes[size]} ${className}`} {...props}>
      <svg className="h-[76%] w-[76%]" fill="none" viewBox="0 0 48 48">
        <path d="M11 8h8v5.6C21.7 9.8 25.5 7 30.8 7 39.7 7 45 13.5 45 24s-5.3 17-14.2 17c-5.1 0-9-2.4-11.8-6.5V47h-8V8Zm18.2 25.6c5.2 0 8-3.7 8-9.6s-2.8-9.6-8-9.6-8.2 3.7-8.2 9.6 3 9.6 8.2 9.6Z" fill="white" fillRule="evenodd" />
      </svg>
    </span>
  );
}

export function BrandWordmark({ className = "" }: { className?: string }) {
  return <span className={`font-semibold tracking-tight ${className}`}><span className="text-ink">Penny</span><span className="text-muted">Wise</span></span>;
}
