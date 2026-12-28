/** For a dialog its parent draws only while it's up: dismissed, it fades out before `close` takes it away. */
import { useState } from 'react'

export function useDismissal(close: () => void) {
  const [open, setOpen] = useState(true)
  return {
    dismiss: () => setOpen(false),
    dialog: { open, onOpenChange: setOpen },
    // The content's own unmount says the fade is over. With `open` still true, the parent took it away itself.
    content: { onCloseAutoFocus: () => void (!open && close()) }
  }
}
