/**
 * Placeholder for the port of UsualUI/Contacts/MessageResults.swift and HermesKit/Search: messages
 * that match a search. The shell renders it in two places: under the matching chats in the phone's
 * list (`variant: 'list'`), and after the chats and actions in the ⌘K palette (`variant: 'palette'`,
 * inside cmdk's `Command.List`, so render `CommandGroup`/`CommandItem` from `@/components/ui/command`).
 * Open a hit with `useShellNavigation().openContact(contactId, { messageId })`, then call `onOpen`
 * (the palette closes). Show nothing below two letters.
 */
export function SearchResults(props: { gatewayId: string; query: string; variant: 'list' | 'palette'; onOpen?: () => void }) {
  void props
  return null
}
