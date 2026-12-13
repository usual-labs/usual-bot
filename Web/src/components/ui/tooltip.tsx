import * as React from "react"
import { cn } from "@/lib/utils"
import { Tooltip as TooltipPrimitive } from "radix-ui"

function TooltipProvider({
  delayDuration = 0,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      {...props}
    />
  )
}

/**
 * Usual Bot's tips show for the pointer only, as the Mac's do (UsualUI/Tip.swift): a screen reader
 * hears the label, and a tip opened by focus came back each time a menu or dialog closed and gave
 * its button the keyboard again, with no pointer near it. Pressing the button hides its tip at
 * once, so it isn't drawn over the menu it opens.
 */
interface TipState {
  /** Set while the trigger takes focus, so the open that follows is ignored. */
  focusing: React.RefObject<boolean>
  pressed: boolean
  setPressed: (pressed: boolean) => void
}

const TipContext = React.createContext<TipState | null>(null)

function Tooltip({
  open,
  defaultOpen = false,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  const [shown, setShown] = React.useState(defaultOpen)
  const [pressed, setPressed] = React.useState(false)
  const focusing = React.useRef(false)
  const state = React.useMemo(() => ({ focusing, pressed, setPressed }), [pressed])
  return (
    <TipContext.Provider value={state}>
      <TooltipPrimitive.Root
        data-slot="tooltip"
        open={open ?? shown}
        onOpenChange={(next) => {
          if (next && focusing.current) return
          setShown(next)
          onOpenChange?.(next)
        }}
        {...props}
      />
    </TipContext.Provider>
  )
}

function TooltipTrigger({
  onFocus,
  onPointerDown,
  onPointerLeave,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  const tip = React.useContext(TipContext)
  return (
    <TooltipPrimitive.Trigger
      data-slot="tooltip-trigger"
      onFocus={(event) => {
        onFocus?.(event)
        // Radix opens the tip right after this, in the same event.
        if (tip) {
          tip.focusing.current = true
          queueMicrotask(() => (tip.focusing.current = false))
        }
      }}
      onPointerDown={(event) => {
        tip?.setPressed(true)
        onPointerDown?.(event)
      }}
      onPointerLeave={(event) => {
        tip?.setPressed(false)
        onPointerLeave?.(event)
      }}
      {...props}
    />
  )
}

function TooltipContent({
  className,
  sideOffset = 0,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  const tip = React.useContext(TipContext)
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={cn(
          "z-50 w-fit origin-(--radix-tooltip-content-transform-origin) animate-in rounded-md bg-foreground px-3 py-1.5 text-xs text-balance text-background fade-in-0 zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95",
          tip?.pressed && "hidden",
          className
        )}
        {...props}
      >
        {children}
        <TooltipPrimitive.Arrow className="z-50 size-2.5 translate-y-[calc(-50%_-_2px)] rotate-45 rounded-[2px] bg-foreground fill-foreground" />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
}

/**
 * The app's tip on any one element, for what used to carry a `title`: the browser's own tip waits
 * longer and looks unlike the rest. `text` null shows none.
 */
function Tip({ text, side = "top", children }: { text: string | null | undefined; side?: React.ComponentProps<typeof TooltipPrimitive.Content>["side"]; children: React.ReactElement }) {
  if (!text) return children
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side}>{text}</TooltipContent>
    </Tooltip>
  )
}

export { Tip, Tooltip, TooltipTrigger, TooltipContent, TooltipProvider }
