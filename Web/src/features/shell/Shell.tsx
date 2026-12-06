import type { AppInfo } from '@shared/api'

/** Placeholder: the app's layout (sidebar, chat, side panel) is built in src/features/shell. */
export function Shell({ info }: { info: AppInfo; onChange: () => void }) {
  return <div className="p-6 text-secondary-ink">Signed in to {info.gateways.filter((gateway) => gateway.signedIn).length} gateway(s).</div>
}
