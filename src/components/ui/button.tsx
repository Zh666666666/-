import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  [
    "relative inline-flex rounded-xl shrink-0 items-center justify-center gap-2 whitespace-nowrap",
    "font-medium tracking-normal select-none",
    "transition-[background-color,border-color,color,box-shadow,transform,scale,translate] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)]",
    "motion-safe:active:scale-[0.98] active:duration-100",
    "disabled:pointer-events-none disabled:opacity-45",
    "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--canvas)]",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ].join(" "),
  {
    variants: {
      variant: {
        default:
          "sheen bg-primary text-primary-foreground shadow-e2 hover:bg-sage-700",
        brass:
          "sheen btn-solid-brass bg-gradient-to-b from-brass-300 to-brass-400 text-ink-900 shadow-e2 hover:from-brass-200 hover:to-brass-300",
        destructive:
          "bg-destructive text-destructive-foreground shadow-e1 hover:brightness-[0.94]",
        outline:
          "border border-[var(--hairline-strong)] bg-[var(--surface)] text-ink-900 shadow-e1 hover:border-sage-500/40 hover:bg-sage-50",
        secondary: "bg-sage-100 text-sage-700 hover:bg-sage-100/70",
        ghost: "text-ink-800 hover:bg-sand-100",
        elder:
          "sheen bg-sage-600 text-white shadow-e2 hover:bg-sage-700",
        success: "bg-[var(--success-soft)] text-emerald-800 hover:brightness-[0.97]",
        warning: "bg-[var(--warning-soft)] text-amber-900 hover:brightness-[0.97]",
      },
      size: {
        default: "h-11 px-4 text-[0.9375rem] md:h-10 md:text-sm",
        sm: "h-9 px-3 text-[0.8125rem] md:h-8",
        lg: "h-12 px-6 text-base md:h-12 md:px-7",
        xl: "h-13 px-7 text-base",
        icon: "size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot : "button";

  return <Comp data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

export { Button, buttonVariants };
