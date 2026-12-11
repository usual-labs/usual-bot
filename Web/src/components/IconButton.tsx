/**
 * Port of UsualUI/Tip.swift and the round bar buttons (`SidePanelIcon`, the sidebar footer's
 * Settings): an icon button whose tooltip is also what a screen reader says it does.
 */
import type { LucideIcon } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

export type IconButtonLook = 'round' | 'plain'

export function IconButton({
  label,
  tip,
  icon: Icon,
  look = 'round',
  size = 36,
  badge,
  pressed,
  className,
  children,
  ...props
}: Omit<ComponentProps<'button'>, 'children'> & {
  /** What it does, for screen readers and its tooltip. */
  label: string
  /** The tooltip, when it says more than the label, such as the key that does the same. */
  tip?: string
  icon: LucideIcon
  /** `round`: on its own disc that floats, as the Mac's glass buttons; `plain`: just the icon. */
  look?: IconButtonLook
  size?: number
  /** A dot or count over the icon's corner. */
  badge?: ReactNode
  /** A toggle that's on, such as the terminal while it shows. */
  pressed?: boolean
  children?: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-pressed={pressed}
          className={cn(
            'relative inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full text-ink outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-50',
            look === 'round' ? 'bg-floating shadow-float hover:bg-selection' : 'text-secondary-ink hover:bg-selection hover:text-ink',
            pressed && 'bg-selection',
            className
          )}
          style={{ width: size, height: size }}
          {...props}
        >
          <Icon className="size-[17px]" strokeWidth={1.75} aria-hidden="true" />
          {badge}
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{tip ?? label}</TooltipContent>
    </Tooltip>
  )
}
