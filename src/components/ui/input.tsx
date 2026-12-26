import * as React from "react";

import { cn } from "@/lib/utils";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "flex h-11 w-full rounded-xl border border-input bg-surface px-3.5 text-[0.9375rem] text-ink-900",
        "shadow-e1 transition-[border-color,box-shadow,background-color] duration-200",
        "placeholder:text-[var(--subtle-foreground)]",
        "hover:border-sage-500/50",
        "focus:border-ring focus:ring-3 focus:ring-ring/20 focus:outline-none",
        "focus-visible:outline-none",
        "disabled:cursor-not-allowed disabled:opacity-50",
        "file:border-0 file:bg-transparent file:text-sm file:font-medium",
        "md:h-10 md:text-sm",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
