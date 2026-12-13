import * as React from "react"
import { cn } from "@/lib/utils"
import { Tooltip as TooltipPrimitive } from "radix-ui"
import { tipShortcut } from "@/features/shell/tipKeys"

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
 *
 * What the tip says beyond the control's label is its description instead, and the key it names its
 * `aria-keyshortcuts`, as Tip.swift gives VoiceOver the tip as the control's hint.
 */
interface TipState {
  /** Set while the trigger takes focus, so the open that follows is ignored. */
  focusing: React.RefObject<boolean>
  pressed: boolean
  setPressed: (pressed: boolean) => void
  /** What the tip says, for the trigger's description. */
  text: string
  setText: (text: string) => void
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
  const [text, setText] = React.useState("")
  const focusing = React.useRef(false)
  const state = React.useMemo(() => ({ focusing, pressed, setPressed, text, setText }), [pressed, text])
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
  ref,
  onFocus,
  onPointerDown,
  onPointerLeave,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  const tip = React.useContext(TipContext)
  const element = React.useRef<HTMLButtonElement | null>(null)
  const [label, setLabel] = React.useState<string | null>(null)
  // The label is the control's own, which only the page knows once it's drawn, and can change
  // under the tip, as Show Terminal's does.
  React.useLayoutEffect(() => {
    const node = element.current
    if (!node) return
    const read = () => setLabel((node.getAttribute("aria-label") ?? node.textContent ?? "").trim())
    read()
    const changes = new MutationObserver(read)
    changes.observe(node, { attributes: true, attributeFilter: ["aria-label"], childList: true, subtree: true, characterData: true })
    return () => changes.disconnect()
  }, [])
  const text = tip?.text ?? ""
  const described = text && label !== null && text !== label ? text : undefined
  return (
    <TooltipPrimitive.Trigger
      data-slot="tooltip-trigger"
      ref={(node) => {
        element.current = node
        if (typeof ref === "function") ref(node)
        else if (ref) ref.current = node
      }}
      // The control's own wins: Slot gives a child's props over these.
      aria-description={described}
      aria-keyshortcuts={(text && tipShortcut(text)) || undefined}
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
  const text = nodeText(children).trim()
  const setText = tip?.setText
  React.useLayoutEffect(() => setText?.(text), [setText, text])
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

/** The words in a tip's content, which may be text inside elements. */
function nodeText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(nodeText).join("")
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return nodeText(node.props.children)
  return ""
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
