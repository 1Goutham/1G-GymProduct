import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Slot } from "radix-ui"

const badgeVariants = cva(
  "group/badge inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-4xl border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap transition-all focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-3!",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground [a]:hover:bg-[color-mix(in_oklch,var(--primary)_80%,var(--background))]",
        secondary:
          "bg-secondary text-secondary-foreground [a]:hover:bg-[color-mix(in_oklch,var(--secondary)_80%,var(--background))]",
        destructive:
          "bg-[color-mix(in_oklch,var(--destructive)_10%,var(--background))] text-destructive focus-visible:ring-destructive/20 dark:bg-[color-mix(in_oklch,var(--destructive)_20%,var(--background))] dark:focus-visible:ring-destructive/40 [a]:hover:bg-[color-mix(in_oklch,var(--destructive)_20%,var(--background))]",
        outline:
          "border-border text-foreground [a]:hover:bg-muted [a]:hover:text-muted-foreground",
        ghost:
          "hover:bg-muted hover:text-muted-foreground dark:hover:bg-[color-mix(in_oklch,var(--muted)_50%,var(--background))]",
        success: "bg-[color-mix(in_oklch,var(--success)_12%,var(--background))] text-success dark:bg-[color-mix(in_oklch,var(--success)_16%,var(--background))]",
        warning: "bg-[color-mix(in_oklch,var(--warning)_14%,var(--background))] text-warning dark:bg-[color-mix(in_oklch,var(--warning)_16%,var(--background))]",
        info: "bg-[color-mix(in_oklch,var(--chart-1)_12%,var(--background))] text-chart-1 dark:bg-[color-mix(in_oklch,var(--chart-1)_18%,var(--background))]",
        brand: "bg-[color-mix(in_oklch,var(--primary)_18%,var(--background))] text-brand-text",
        link: "text-primary underline-offset-4 hover:underline",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span"

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
