/** A link in a message: one to the app itself opens here, anything else in a new tab. */
import type { ComponentProps } from 'react'
import { followLink } from '@/features/shell/appLinks'

export function OutLink(props: ComponentProps<'a'>) {
  return <a {...props} target="_blank" rel="noopener noreferrer" onClick={followLink} />
}
