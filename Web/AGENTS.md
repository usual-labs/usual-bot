# Web: the brain, and the Mac's screens

What Usual Bot knows and does, for both apps, and what the Mac app shows. How the Mac app is put
together is in [docs/agents/mac.md](../docs/agents/mac.md), how a gateway is talked to in
[canonical-protocol.md](../docs/agents/canonical-protocol.md).

## Where things go

| Path | What |
|---|---|
| `src/model/` | **The brain, run by both apps.** Classes extending `Observable`: the gateways, chats, rooms, the list, routines, vault, voice… |
| `src/gateway/` | The link to a gateway: its socket, its protocol, its errors. The iPhone runs this too |
| `shared/` | What the page, its server and the Mac app agree on. `api.ts` is the page's calls to the server |
| `server/` | Signs in, keeps tokens, and passes the page's calls and sockets to the gateway, which refuses pages. On the Mac it runs inside the app. The iPhone runs its sign-in files (`gateway.ts`, `gateways.ts`, `cloud.ts`, `pkce.ts`, `address.ts`): nothing of Node's in them |
| `src/features/<area>/` | The Mac's screens. `desk` is what the app has around its window: the panel, menu bar item, Dock, widget |
| `src/components/ui/` | shadcn/ui components, restyled with our tokens |
| `src/demo/` | Demo mode, for both apps. A feature adds its made-up state with `registerDemo` (`registry.ts`) |
| `vendor/hermes/` | Hermes's own client (MIT), copied by `scripts/vendor-hermes.sh`. Don't edit it; wrap it in `src/gateway/` |
| `artwork/` | Pictures both apps use, and the GPT-Live call's page |
| `tests/`, `e2e/` | Vitest, whose protocol tests replay `tests/fixtures/gateway/*.jsonl`; Playwright, against the demo |

## The brain

- **It draws nothing** and asks `@/lib/page` rather than `window` or `document`, because the iPhone has neither
  ([iphone.md](../docs/agents/iphone.md), Traps). After a change here, run `pnpm check` in `Mobile/` too.
- A change calls `changed()`; views read with `useModel(model)`. No other state library.
- The gateway is reached only through `GatewayLink` (calls and events) and `gatewayFetch` (HTTP).
  Every call about a session carries its `profile` (canonical-protocol.md).
- `AppModel` makes one `GatewayModel` for the gateway in use and lets it go on switching.
- Comments that name a gateway version or a `file.py:line` hold years of its quirks. Keep them.

## Where things are kept

- **On the gateway:** a Bot's section and pin (`BotMetaWrite`), and each chat's notification level and mute (the
  plugin's `settings["alerts"]`), so every device agrees. Also a copy of each setting the person syncs (`src/model/settings/Synced.ts`):
  one that should be the same everywhere goes in `syncedList.ts`, and whoever shows it listens with `local.onChange`.
- **With the sign-ins, on this device:** the sections and their order, pinned chats' order, a room's section and
  pin (`/api/gateways/:id/shared`), and the person's keys for scoring replies (`server/scoring.ts`).
- **On this device** (`src/lib/storage.ts`, and the offline copy in `src/model/offline/`): drafts, the last chat,
  snoozes, looks and choices. `GatewayStore.wipe` deletes a gateway's when it's signed out: a new key that belongs
  to a gateway registers with `GatewayStore.onWipe`.

## Look and words

- Colours only through the tokens in `src/styles.css` (`bg-pane`, `text-secondary-ink`, `bg-user-bubble`…), Lucide
  icons, no glass: what floats is solid `bg-floating` with `shadow-float`.
- Text is 12 (a second line), 13 (rows, controls), 15 (messages, a card's title), 17 or 22 px (titles), and 10 only for a count in
  a small badge. Semibold is for titles at 17 and 22, counts, unread names and a search's matches; the rest is medium.
- The pointer comes from `src/styles.css`, never a class on a control. Hover is `hover-fill` (`row-fill` for a row whose
  main button has others beside it). In a row with a switch only the switch, `RowOpener`'s arrow and `SyncMark` are clickable:
  the words get no `<label>`, pointer or hover.
- Text follows [writing.md](../docs/guides/writing.md). People see "Bots", never "agents".
- Every screen handles light and dark, the keyboard and VoiceOver, offline and reconnecting, a reply running.
- What only the Mac app can do is behind `desktop` (`src/lib/desktop.ts`) and the bridge in `shared/desktop*.ts`. Without it
  the page still runs in a browser, for development and the browser tests.

## Working here

- `pnpm install`, then see it in the app: `USUALBOT_DEMO=1 pnpm live` in `Desktop/`. `USUALBOT_DEMO=1 pnpm dev` here
  opens the page alone, in a browser, which is quicker for a screen that needs nothing of the Mac's.
- `pnpm check` (types, lint, tests) before calling anything done. Browser tests (`pnpm e2e`) only when asked.
- In development `window.usualBot` is the app model.
