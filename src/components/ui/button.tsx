import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-none text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow hover:bg-primary/90",
        destructive:
          "bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90",
        outline:
          "border border-input bg-secondary shadow-sm hover:bg-accent hover:text-accent-foreground",
        outlineDanger:
          "border border-destructive bg-background text-destructive hover:bg-destructive/10",
        secondary:
          "bg-secondary text-secondary-foreground shadow-sm hover:bg-secondary/80",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        quiet: "text-muted-foreground hover:bg-muted hover:text-foreground",
        inverse: "bg-inverse text-on-color hover:bg-inverse/90",
        link: "text-primary underline-offset-4 hover:underline",
        viewToggle:
          "bg-card text-muted-foreground hover:bg-muted/60 focus-visible:ring-inset aria-pressed:bg-muted aria-pressed:font-semibold aria-pressed:text-foreground",
        filter:
          "h-fit justify-start px-0 py-0 font-normal text-foreground hover:text-primary text-left",
        date: "justify-start text-left font-normal text-muted-foreground",
        combobox:
          "h-auto min-h-10 w-full justify-between whitespace-normal border border-input bg-background text-left font-normal text-muted-foreground shadow-sm hover:bg-accent",
        choice:
          "justify-start border border-border-strong bg-card text-left hover:bg-muted",
        queue:
          "h-auto w-full justify-start whitespace-normal border border-border bg-card p-3 text-left hover:bg-muted/40",
        entry:
          "justify-start whitespace-normal text-left text-foreground hover:text-primary",
        calendarDay:
          "justify-between text-xs font-medium text-foreground hover:text-primary md:text-sm",
        calendarEntry:
          "justify-start gap-1.5 whitespace-normal bg-muted text-left text-xs text-foreground hover:bg-accent",
        overlay: "bg-overlay/50 text-on-color hover:bg-overlay/70",
        mediaThumbnail:
          "relative overflow-hidden border border-border bg-muted hover:opacity-85",
        mediaDark:
          "overflow-hidden border-2 border-transparent bg-overlay text-on-color opacity-70 hover:opacity-100 focus-visible:ring-on-color aria-[current=true]:border-on-color aria-[current=true]:opacity-100",
        mediaLight:
          "overflow-hidden border-2 border-transparent bg-background hover:border-border-strong aria-[current=true]:border-foreground",
        mediaDownload:
          "flex-col gap-1 bg-overlay/40 text-center text-xs text-on-color hover:bg-overlay/60",
        mediaMore: "bg-inverse text-center text-inverse-foreground hover:opacity-85",
        dropzone:
          "flex-col border-2 border-dashed border-border-strong text-center hover:bg-muted/30",
      },
      size: {
        compact: "h-7 px-2 text-xs",
        sm: "h-8 px-3 text-xs",
        field: "h-11 sm:h-9 px-3",
        default: "h-10 px-5 py-2",
        lg: "h-12 px-8",
        action: "h-control min-w-action shrink-0 px-control-x py-2 text-sm leading-5",
        actionIcon: "h-control w-control shrink-0 p-0",
        segment: "h-control min-w-0 px-control-x",
        iconXs: "h-7 w-7 p-0",
        iconSm: "h-8 w-8 p-0",
        icon: "h-9 w-9 p-0",
        iconLg: "h-11 w-11 p-0",
        badgeIcon: "h-4 w-4 p-0",
        bare: "h-auto px-0 py-0",
        filter: "h-fit px-0 py-2",
        combobox: "h-auto min-h-10 w-full px-3 py-2",
        choice: "h-auto w-full p-4",
        calendarEntry: "h-auto w-full px-1.5 py-1",
        thumbnail: "h-24 w-24 shrink-0 p-0",
        filmstrip:
          "h-full w-24 shrink-0 p-0 [@media(max-height:420px)]:h-11 [@media(max-height:420px)]:w-16",
        filmstripShort: "h-20 w-24 shrink-0 p-0",
        overlayFill: "h-full w-full p-0",
        dropzone: "h-auto w-full p-6",
        reportDisclosure: "h-auto min-h-control w-full min-w-0 items-start px-0 py-1",
        galleryHeader:
          "h-8 px-3 text-xs [@media(max-height:420px)]:h-11 [@media(max-height:420px)]:min-w-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
  fullWidth?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className: userClassName, variant, size, fullWidth, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    const className = cn(fullWidth && "w-full", userClassName)
    return (
      <Comp
        data-button-size={size}
        className={cn(buttonVariants({ variant, size, className }), "rounded-none")}
        ref={ref}
        {...props}
      />
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
