/** Ask Hermes and Bring Over, each in a section of its own. */
import { askHermes } from '@/features/askHermes/askHermes'
import { BringOverSection } from '@/features/bringOver/BringOverHost'
import { SettingsSection } from '@/features/settings/parts'

export function GatewaySetupSections() {
  return (
    <>
      <SettingsSection title="Ask Hermes" footer="Your main Bot sets up what Usual Bot has no screen for.">
        <button
          type="button"
          onClick={() => askHermes()}
          className="flex min-h-11 w-full cursor-pointer items-center px-3.5 py-2 text-left text-[14px] text-ink outline-none hover:bg-selection focus-visible:bg-selection"
        >
          Ask Hermes
        </button>
      </SettingsSection>
      <BringOverSection />
    </>
  )
}
