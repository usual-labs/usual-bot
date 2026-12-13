/**
 * Port of UsualUI/Settings/FreeModelSection.swift and Connect/PowerHermesView.swift: Nous's free
 * model when Hermes offers it, whether it's in use, and Use Free Model, which asks first; and "How
 * should Hermes reply?", the step "I'm new" shows first when Hermes has no model that works.
 *
 * Usual Bot never claims the free model: Hermes does that only from its own Desktop app or
 * `hermes setup` (decisions.md › What powers Hermes). A browser check Nous asks for opens in a new
 * tab; the page can't see how it went, so it doesn't report it.
 */
import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Confirm } from '@/features/setup/Confirm'
import { ModelSetupSheet } from '@/features/setup/ModelSettings'
import { openPage } from '@/features/setup/ModelSettingsParts'
import { SettingsRow, SettingsSection } from '@/features/settings/parts'
import { useModel } from '@/model/observable'
import { type FreeModel, freeModelLimits, type ModelSetup } from '@/model/setup/modelSetup'

/** Models and keys' "Free Model". Hidden when Hermes doesn't offer it. */
export function FreeModelSection({ setup, online }: { setup: ModelSetup; online: boolean }) {
  useModel(setup)
  const free = setup.freeModel
  if (!free) return null
  return (
    <SettingsSection title="Free Model" footer={freeModelLimits}>
      <FreeModelRow setup={setup} free={free} online={online} />
    </SettingsSection>
  )
}

function useFreeModelSwitch(setup: ModelSetup) {
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const use = () => {
    setSaving(true)
    setProblem(null)
    void setup.useFreeModel().then((result) => {
      if (result.kind === 'failed') setProblem(`Couldn’t switch to the free model: ${result.message}`)
      setSaving(false)
    })
  }
  return { saving, problem, use }
}

function FreeModelRow({ setup, free, online }: { setup: ModelSetup; free: FreeModel; online: boolean }) {
  const [confirming, setConfirming] = useState(false)
  const { saving, problem, use } = useFreeModelSwitch(setup)
  return (
    <>
      <SettingsRow
        label={
          <span className="flex flex-col">
            <span>{free.label}</span>
            <span className="text-[13px] text-secondary-ink select-text">{free.model}</span>
          </span>
        }
      >
        {setup.usesFreeModel ? (
          <span className="text-secondary-ink">In use</span>
        ) : (
          <span className="flex items-center gap-1.5">
            {saving && <LoaderCircle role="status" aria-label="Switching" className="size-4 animate-spin text-secondary-ink" />}
            <Button type="button" variant="outline" size="sm" disabled={!online || saving} onClick={() => setConfirming(true)}>
              Use Free Model…
            </Button>
          </span>
        )}
      </SettingsRow>
      {free.check && !setup.isDemo && (
        <SettingsRow label="Nous wants a quick check in your browser.">
          <Button type="button" variant="outline" size="sm" disabled={!online} onClick={() => free.check && openPage(free.check)}>
            Open Check
          </Button>
        </SettingsRow>
      )}
      {problem && <p className="px-3.5 py-2.5 text-[13px] text-needs-you-ink">{problem}</p>}
      <Confirm open={confirming} title="Use the free model for your main Bot and new Bots?" message="Bots with a model of their own keep it." action="Use Free Model" onConfirm={use} onClose={() => setConfirming(false)} />
    </>
  )
}

/**
 * "I'm new", when Hermes has no model that works (`setup.needsModel`): the free model first, when
 * Hermes offers it, and Add a Key Instead, which opens Models and keys over it. The Welcome's
 * first-Bot step shows this in its place until Hermes can reply; it refreshes `setup` itself.
 */
export function PowerHermes({ setup, online }: { setup: ModelSetup; online: boolean }) {
  useModel(setup)
  const [addingKey, setAddingKey] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const { saving, problem, use } = useFreeModelSwitch(setup)
  const free = setup.freeModel
  return (
    <div className="mx-auto flex w-full max-w-[460px] flex-col px-[18px]">
      <h2 className="pt-6 text-center text-[25px] font-bold text-ink">How should Hermes reply?</h2>
      <p className="pt-1 pb-[18px] text-center text-[15px] text-secondary-ink">Hermes needs a model before your Bot can answer.</p>
      {free && (
        <div className="flex flex-col gap-1 rounded-[20px] bg-pane p-4">
          <span className="text-[17px] font-semibold text-ink">Free Model</span>
          <span className="text-[14px] text-secondary-ink">
            {free.label} · {free.model}
          </span>
          <span className="pt-1 text-[14px] text-ink">{freeModelLimits}</span>
        </div>
      )}
      {problem && <p className="pt-3.5 text-[14px] text-danger">{problem}</p>}
      {!online && <p className="pt-3.5 text-[14px] text-secondary-ink">You’re offline. You can do this when Hermes is back.</p>}
      <div className="flex flex-col items-stretch gap-2.5 py-4">
        {free ? (
          <>
            <Button type="button" size="lg" disabled={!online || saving} onClick={() => setConfirming(true)}>
              {saving && <LoaderCircle aria-hidden="true" className="animate-spin" />}
              {saving ? 'Switching…' : 'Use Free Model'}
            </Button>
            <Button type="button" variant="ghost" className="text-secondary-ink" onClick={() => setAddingKey(true)}>
              Add a Key Instead
            </Button>
          </>
        ) : (
          <Button type="button" size="lg" onClick={() => setAddingKey(true)}>
            Add a Key
          </Button>
        )}
      </div>
      <Confirm open={confirming} title="Use the free model for your main Bot and new Bots?" action="Use Free Model" onConfirm={use} onClose={() => setConfirming(false)} />
      {addingKey && (
        <ModelSetupSheet
          setup={setup}
          online={online}
          close={() => {
            setAddingKey(false)
            // A key or sign-in there may fix it: ask Hermes again, and this step goes once it can reply.
            void setup.refresh()
          }}
        />
      )}
    </div>
  )
}
