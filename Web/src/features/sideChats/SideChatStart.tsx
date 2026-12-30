/** The top of a side chat: what the Bot knows already, as the main chat's messages aren't shown again. */

export function SideChatStart({ name }: { name: string }) {
  return (
    <p className="mx-auto my-0 max-w-[440px] px-4 pt-6 pb-2 text-center text-[13px] text-pretty text-secondary-ink">
      {name} knows everything your main chat had when this started. What you say here stays here until you add it to the main chat.
    </p>
  )
}
