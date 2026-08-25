/** SENTINEL button — shadcn cva pattern, watch-floor styling. */
import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium transition-all outline-none focus-visible:ring-[3px] focus-visible:ring-phosphor/40 disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 cursor-pointer",
  {
    variants: {
      variant: {
        primary:
          "bg-phosphor text-abyss hover:bg-phosphor/90 shadow-[0_0_24px_rgba(255,174,61,0.18)]",
        outline:
          "border border-line-2 bg-transparent text-snow hover:border-phosphor/60 hover:bg-phosphor-wash",
        ghost: "text-fog hover:bg-panel-2 hover:text-snow",
        danger:
          "border border-critical/40 bg-transparent text-critical hover:bg-critical/10",
        link: "text-phosphor underline-offset-4 hover:underline",
      },
      size: {
        sm: "h-8 px-3 text-xs",
        md: "h-9 px-4 text-sm",
        lg: "h-11 px-6 text-sm",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, ...props }: ButtonProps) {
  return <button className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
