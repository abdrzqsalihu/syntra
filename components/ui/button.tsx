import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

// Pill buttons. Electric Violet (primary) for the actions that matter -- start, join, schedule --
// "contrast" (white on dark, ink on light) for neutral primary actions,
// "soft" (a raised tile) for secondary, ghost for tertiary. Red only for leave/end.
const buttonVariants = cva(
  "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold transition-[background-color,border-color,color,transform] duration-150 ease-enter focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/60 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-signal text-signal-on hover:bg-signal/90",
        contrast: "bg-content text-canvas hover:bg-content/90",
        soft: "bg-tile text-content ring-1 ring-inset ring-hairline hover:bg-tile/70 hover:ring-hairline-strong",
        secondary: "bg-transparent text-content ring-1 ring-inset ring-hairline-strong hover:bg-content/[0.05]",
        ghost: "text-content-2 hover:bg-content/[0.06] hover:text-content",
        danger: "bg-danger/10 text-danger ring-1 ring-inset ring-danger/25 hover:bg-danger/15",
        "danger-solid": "bg-danger text-white hover:bg-danger/90",
        link: "h-auto rounded-none px-0 font-medium text-content underline-offset-4 hover:underline",
        // Aliases kept for older call sites.
        default: "bg-signal text-signal-on hover:bg-signal/90",
        accent: "bg-signal text-signal-on hover:bg-signal/90",
        quiet: "bg-tile text-content ring-1 ring-inset ring-hairline hover:bg-tile/70",
        outline: "bg-transparent text-content ring-1 ring-inset ring-hairline-strong hover:bg-content/[0.05]",
        destructive: "bg-danger text-white hover:bg-danger/90",
      },
      size: {
        sm: "h-8 px-3.5 text-[12.5px]",
        default: "h-10 px-4 text-[13.5px]",
        lg: "h-11 px-5 text-[14px]",
        xl: "h-12 px-6 text-[14.5px]",
        icon: "h-10 w-10",
        "icon-sm": "h-8 w-8",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    )
  }
)
Button.displayName = "Button"

/** Round icon button with a hairline ring, as on the meeting headers. */
const IconButton = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { size?: number; active?: boolean }>(
  ({ className, size = 40, active, style, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      style={{ width: size, height: size, ...style }}
      className={cn(
        "relative grid shrink-0 place-items-center rounded-full ring-1 ring-inset transition-[background-color,color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/60 disabled:opacity-40 [&_svg]:h-[18px] [&_svg]:w-[18px]",
        active ? "bg-brand/15 text-brand ring-brand/40" : "bg-transparent text-content-2 ring-hairline-strong hover:bg-content/[0.06] hover:text-content",
        className
      )}
      {...props}
    />
  )
)
IconButton.displayName = "IconButton"

export { Button, IconButton, buttonVariants }
