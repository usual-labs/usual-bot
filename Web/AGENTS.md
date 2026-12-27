# Usual Bot for the web

The same Usual Bot as the Mac and iPhone apps, in a browser, self-hosted. Same features, another
surface. Why it's built this way is in [docs/agents/web.md](../docs/agents/web.md); read it first.

## Shape

- **The page** (`src/`, Vite + React + TypeScript) runs the chat logic, as the Mac app does.
- **Our server** (`server/`, Hono on Node) signs in to gateways, keeps their tokens, relays the
  gateway's socket and HTTP API, and serves the page. Browsers can't talk to a gateway directly: it
  refuses other websites and its sign-in returns only to 127.0.0.1.
  The iPhone trial (`../Mobile`) runs its sign-in files on the phone: keep Node out of `gateway.ts`,
  `gateways.ts`, `cloud.ts`, `pkce.ts` and `address.ts`.
- **The contract** between them is `shared/api.ts`. Gateway calls pass through unchanged:
  `/api/gateways/:id/ws` (the JSON-RPC socket), `/api/gateways/:id/socket?path=…` (other gateway
  sockets) and `/api/gateways/:id/http/<gateway /api path>`.
- **Hermes's own client** is in `vendor/hermes/` (MIT, copied by `scripts/vendor-hermes.sh`). Don't
  edit it; wrap it in `src/gateway/`.

## Where things go

| Path | What |
|---|---|
| `src/gateway/` | The link (`GatewayLink`), the canonical protocol's routing and fences, anything about the wire |
| `src/model/` | Domain classes ported from HermesKit (AppModel, ChatThread, RoomThread, Roster…), extending `Observable` |
| `src/features/<area>/` | Screens and components for one area, ported from UsualUI (`shell`, `sidebar`, `thread`, `composer`, `rooms`, `profile`, `routines`, `apps`, `settings`, `setup`, `askHermes`, `bringOver`, `voice`, `terminal`, `screen`, `search`, `library`, `files`, `vault`, `pause`, `notifications`, `installed`, `report`, `usage`, `connect`) |
| `src/components/ui/` | shadcn/ui components, restyled with our tokens where needed |
| `src/demo/` | Demo mode's made-up gateways and Bots (the port of `AppModel.demo()`) |
| `src/lib/desktop.ts`, `shared/desktop.ts`, `server/desktop.ts` | Usual Bot Desktop (`../Desktop`, an experiment): the page's bridge to the Electron app and the server's guard there. Everything for it is behind `isDesktop`; see docs/agents/desktop.md |
| `src/styles.css` | Theme tokens from UsualUI's `Theme.swift`, light and dark |
| `public/sw.js` | The service worker: Web Push and the installable app |
| `tests/` | Vitest; protocol tests replay `../Packages/HermesKit/Tests/HermesKitTests/Fixtures/*.jsonl` |
| `e2e/` | Playwright, against demo mode |

## Porting from Swift

- Port behaviour, not just screens. HermesKit and UsualUI hold years of gateway quirks; each one is a
  bug if it's dropped. Start each ported file with `/** Port of HermesKit/Chat/ChatThread+Queue.swift. */`
  and keep the Swift comments that explain a reason.
- Domain classes extend `Observable` (`src/model/observable.ts`) and call `changed()` after a change.
  Views read them with `useModel(model)`. No other state library.
- Gateway access only through `GatewayLink` (RPC and events) and `gatewayFetch`/`gatewayJSON` (HTTP).
  Every call about a session carries its `profile` (canonical-protocol.md).
- Where the web can't do what the Mac does, say so in a comment and follow docs/agents/web.md ›
  Not on the web.

## Look and words

- shadcn/ui (Radix, Tailwind 4) and Lucide icons, coloured only through the tokens in
  `src/styles.css` (`bg-pane`, `text-secondary-ink`, `bg-user-bubble`…), never raw colours.
- Match the Mac app's layout, sizes and spacing (UsualUI `Theme.swift`, `Bubbles.swift`); the phone
  layout follows the iPhone app. No glass: what floats is solid `bg-floating` with `shadow-float`.
- Text says what happened and what to do next. Users see "Bots", never "agents".
- Light and dark, keyboard and screen readers, offline and reconnecting, a reply running: every
  screen handles all of them.

## Storage

- On the server (`/api/gateways/:id/shared`, `SharedSidebar`), shared by every browser: the list
  and order of sidebar sections, the order of pinned chats, a room's section and pin. A Bot's own
  section and pin are saved on the Bot (`BotMetaWrite`). Gateways and sign-ins are the server's own.
- On the gateway where Hermes has a place: a Bot's pause (`ui_meta['usual-bot']`, with its
  revision) and, from plugin 0.17.0, each chat's notification level and mute (the plugin's
  `settings["alerts"]`; older plugins keep them per browser).
- Per browser (`src/lib/storage.ts`; IndexedDB for the offline copy, `src/model/offline/`): the
  gateway in use, the last chat on each, folded sections, appearance, Simple or Advanced, sidebar
  width, dictation choice, drafts, offline copy, notification choices, pinned messages and earlier
  chats, snoozes, the Unread filter, people denied on a messaging app, a Bring Over under way.
  `GatewayStore.wipe` deletes a gateway's when it's signed out, here or in another browser: a new
  per-gateway key registers with `GatewayStore.onWipe`.

## The model

- `AppModel` holds the gateways and the one in use; it makes one `GatewayModel` for that gateway and
  lets it go on switching. Views get them from `src/model/react.tsx` (`useApp`, `useActiveGateway`,
  `useThread`…). In development the page also sets `window.usualBot` to the app model.
- Feature state for the demo goes through `registerDemo` in `src/demo/registry.ts`.

## Working here

- `pnpm install`, then `pnpm dev` (server on 8788, page on 5173). `USUALBOT_DEMO=1 pnpm dev` runs
  demo mode with no gateway. Run builds and tests under `taskpolicy -c utility`: the developer's
  gateway shares this Mac.
- `pnpm check` (types, lint, tests) before calling anything done; `pnpm build` for the image's files.
- Packages: prefer what Hermes's web app already uses. Name every new one and why in the pull request.
- Keep files under 500 lines.
- Never write to the developer's real gateway: test against a throwaway gateway or demo mode. On the
  real one, only a throwaway Bot may be written to; real Bots are read-only.
