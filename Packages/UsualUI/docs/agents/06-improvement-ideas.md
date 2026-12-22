# UsualUI: improvement ideas

## Planned/aspirational

Add only actionable observations with impact, rough effort, affected area and status (open/in-progress/done); prune or mark shipped items.

- **A trackpad scroll that never stands still while history is built** (open, large). AppKit's
  scrolling thread waits out each commit that changes the conversation's document, which shows as
  a single frozen frame now and then while earlier messages come in. See "A trackpad scroll
  still stands still" in the known issues for how often. Untried: building a lot's rows in a
  second hosting view off screen and adding the finished view in one cheap commit.
- **A switch to a kept chat that costs the window nothing** (open, medium). About 70 ms of main
  thread is left in a switch between kept chats on the Mac, none of it in the messages: the
  sidebar, the header, the message box and the window. With a click that isn't held, the
  Electron app the Mac is measured against is still about 10 ms ahead.
- **Kept chats brought to the zoom at quiet moments** (open, medium). A hidden kept chat takes a ⌘+/⌘− zoom only when it's shown (`KeptZooms`, 149 and 438 ms a switch with 100 and 300 rows); bringing them to it one at a time when nothing moves, as spare lots are built (`ScrollTracker.spareWait`), would have them ready.
- **Opening a chat with a first batch of earlier messages in the same half second** (open,
  small). In the demo, opening a chat whose newest messages don't fill the screen held the main
  thread for about 150 ms shortly after it was drawn (December 2026, one sampled run each of two
  chats; SwiftUI laying out the added rows). Not looked into further.
- **A cheaper update for Send on iPhone** (open, medium). The update that builds your message and lowers the keyboard is about 150–250 ms of main thread in the Debug iOS 27 Simulator (December 2026), the same with the box emptied first; most of it is the Swift runtime and SwiftUI, and it doesn't grow with the chat's length. Not profiled in Release or on a device. Named costs on every Send: the + menu's body asks `UIImagePickerController.isSourceTypeAvailable(.camera)` and `ScannedDocument.isSupported` again (`AttachButton.picker`, 10–12 ms), and the bodies of the hidden chat list (`ContactsSplitView`, its section headers' "N chats") and `RootView` run again, for a reason not found yet.
- **Rooms kept built like chats** (open, medium). Opening a room replaces `ThreadPane`, so every
  kept chat goes, and a room is built again each time it's opened.
- **The window's drag regions while history loads** (open, small). AppKit's walk for them was
  about 12% of main-thread time in one trace. Try the window without
  `.windowBackgroundDragBehavior(.enabled)`.
- **A side panel that starts to open on the click** (open, medium). With the kept chats held and the profile kept built, the first moving frame still comes 116–133 ms after the toggle in the Debug demo at 1800 pt (see the known issues), against 50 ms wanted; the `SlideClock` that keeps the header's buttons beside the panel added 17–50 ms to the `GeometryEffect`'s 83, almost all in the toggle's own update (about 100 ms opening, 85 closing). Not found yet where it goes; profile a toggle in a long chat, comparing the `TimelineView` around the chat and the `slideClock` environment change against the `GeometryEffect` build. The kept chats' release after the slide costs a 30-odd ms frame each, which a lazy stack for the Mac's conversation would make smaller.
- **Reduce Motion for the Mac's terminal drawer** (open, small). It slides whatever the setting; the side panels don't slide with Reduce Motion on. A fade, or no animation, would suit it better.
- **One reply as several bubbles** (open, small). A long reply is one bubble. Splitting it at block boundaries would read better.
- **Reaction pills are 26 pt tall on iPhone** (open, small). `MessageRow.reactionPills` sits close under the bubble, so a larger hit area there would overlap the next message; it needs spacing decided with the transcript layout.
- **A table column never narrower than its longest word** (open, small). `TableLayout` narrows a column to 90 pt, so a long word breaks mid-word ("productio / n"); scrolling sideways instead would keep words whole.
- **Share a stretched table's extra width across its columns** (open, small). A narrow table stretched to its reply (`ReplyParts`, `TableLayout.fillsPlacedWidth`) gives all the extra to its last column.
- **iPhone's Copy and Expand on a table card overlap** (open, small). Their tap areas overlap by 16 pt at the card's top right.
- **UsualUI's tests in more than one process** (open, medium). The hosted suites share one main thread (`07-known-issues.md`, Tests). Split into three concurrent `swift test` processes, the same run took 50 s locally rather than 96 s, but SwiftPM locks `.build` for each run and only its hidden `--ignore-lock` lets them overlap. A cheaper `AppModel.demo()` would help every suite instead.
