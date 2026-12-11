import { Toaster as Sonner, type ToasterProps } from 'sonner'
import { useResolvedAppearance } from '@/theme/appearance'

/**
 * Toasts sit at the top right, under the chat's bar, where the Mac's banners come in, in the app's
 * own colours (shadcn's, without next-themes). Not at the bottom: there they covered Send and Stop.
 */
function Toaster(props: ToasterProps) {
  const theme = useResolvedAppearance()
  return (
    <Sonner
      theme={theme}
      position="top-right"
      offset={{ top: 62, right: 16 }}
      mobileOffset={{ top: 66, left: 12, right: 12 }}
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
