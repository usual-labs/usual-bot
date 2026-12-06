import { Toaster as Sonner, type ToasterProps } from 'sonner'
import { useResolvedAppearance } from '@/theme/appearance'

/** Toasts sit at the bottom right, in the app's own colours (shadcn's, without next-themes). */
function Toaster(props: ToasterProps) {
  const theme = useResolvedAppearance()
  return (
    <Sonner
      theme={theme}
      position="bottom-right"
      className="toaster group"
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)'
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
