# UsualUI: known issues

Record a new issue as symptom → root cause → verified fix or workaround → prevention, with status, and label untested recommendations. Once fixed, keep only the trap and how to avoid it.

## Conversation scrolling

- **Lazy transcript heights and competing scroll owners can leave blank space.** The old
  `LazyVStack`, size-change bottom anchor and geometry callbacks could disagree after a rewrap,
  scroll or app switch; a 500 ms settling timer only hid some occurrences. A long fake transcript
  also triggered a SwiftUI `ForEachState` / `LazyScrollable` assertion through accessibility.
  Chats and rooms now measure loaded messages in a `VStack`. One policy follows the end, leaves
  hand scrolling alone and clamps out-of-bounds positions once the gesture ends or the app returns.
  Do not restore estimated bounds or a second size-change anchor without testing long, uneven
  histories, a running reply and reading older messages. `--demo-long-chat` supplies that fixture.
  Group accessibility per message, not around the whole transcript, so Mac accessibility can
  expose the messages without traversing one enormous group.
- **A conversation must only move up.** Following the end, anything that leaves the bottom pulls
  everything above it down. A real turn moved your message down 40 pt four times: the "Thinking…"
  row left with each tool call and came back after it, and the to-do and helper lines vanished
  when the turn ended. Now the newest tool line carries the working status instead of a row of its
  own, a finished turn keeps its lines as a `.progress` item, and `GrowsOnly` keeps any other space
  that leaves (an answered card, a background helper) until something fills it, the reader scrolls
  it out of sight, or an undo, reload or width change lets it go. Measured on a real gateway, frame
  by frame: up only. A new row that comes and goes at the end needs the same care; `GrowsOnly` hides
  the bounce but leaves a gap. On the Mac the rows have a hosting view of their own, which redraws
  as soon as a card goes, an update before the view around it hands in the new `arrival`: given
  `arrival` as a value, `GrowsOnly` saw the rows shrink with nothing arrived and kept nothing, and
  answering a card dropped the chat by the card's height (December 2026). So it reads `arrival`
  where it's laid out (`GrowsOnlyAtEnd`); anything else that layout needs to see change with the
  rows must be read there too, including a card's height. Seen in the demo, whose cards answer:
  Forge's migration card. On the Mac a card you answered keeps up to its own height, so a card
  taller than `GrowsOnly.limit` no longer moves the chat by the rest. `GrowsOnly` once kept space
  for any shrink, so a chat sometimes opened over a blank below its last message (seen on a real
  gateway, November 2026): something above got shorter as it opened. It now starts keeping space
  only in a layout where `arrival` changed. Which shrink it was (an image loading, a reload) wasn't
  pinned down.
- **A scroll by hand can still be under way when you ask for the end.** While the scroll view
  reports a hand phase the policy corrects nothing, and the phase's end decides anew whether the
  chat follows. So a message sent mid-scroll stayed out of sight and its reply wasn't followed:
  seen on the Mac by feeding the conversation's scroll view a trackpad scroll with no end phase
  (fingers still resting, or the last phase lost), then sending. Sending and Jump to latest now end
  the hand scroll in `ConversationScrollState` (`showEnd`); any new way to ask for the end must go
  through it. If the same gesture then moves on without a phase change, the policy pulls it back
  to the end until it ends. Not tried with a real trackpad, a Magic Mouse or a flick on a phone.
- **The non-lazy transcript costs every built message on every layout.** A 165-message demo chat
  took about 800 ms to open and 37 ms per resize step even in Release. `TranscriptWindow` builds the
  newest 24 rows. Earlier ones come only from Load earlier messages. A jump to a message more than 24 rows above what's built (`TranscriptWindow.near`)
  gets a window of its own around it, apart from the newest
  (`TranscriptWindow.go`, Mac only: `jumpsApart`), which adds later messages as the reader nears its bottom; its end isn't
  followed and the way back shows, and the way back (or a message you send) builds the newest
  page in its place (`ConversationScroll.showLatest`). `near` stays 24 when the opening page
  grows: scaled with that page to 72, a jump about 70 rows up a long room joined down to the
  newest and built 90 rows. The last lot down from a far jump builds the newest when 12 or fewer
  remain (`setLast`, `joinsNewest`: kept at 12 when the page went to 24, so a lot stays small); a short scroll down from the jump
  can reach them while the old message is still built, and End has to put the newest page back
  even though the newest are already shown (`needsNewestPage`). On the Mac a
  chat at its end gives rows beyond the kept screens back. iPhone keeps the newest page as it grows, as before.
  A drop in the update right after a reply ends took the rows' arrival spring: on screen the rows
  above jumped, then eased about 60 pt over the NEW line. So a drop waits for the spring's end
  (`RowsBack.spring`, one wake, as an `.animation` reports no end), and nothing else holds it.
  Don't make it wait for a zoom's held rows: rows more than 1.5 screens from sight stay held
  while the reader follows the end, so drops stopped for good after one ⌘+.
  Building down to the match held the Mac
  for seconds in an 882-item chat. The offscreen harness that measured this hosted `TranscriptView` in an
  `NSHostingView` and timed `layoutSubtreeIfNeeded()`. Following the end, a chat under two screens
  tall counts as near the top, so on a tall window nearly every chat added a page as it opened:
  42 messages built before the first frame instead of 12, about 100 ms of a 233 ms switch on a real
  gateway (2,500 pt window, November 2026). A page the screen doesn't need yet now comes 500 ms
  after the chat is drawn (`earlierCanWait`), and not at all if you've moved on. A chat too short to
  fill the screen still adds it at once, so those chats still open at the old speed.
- **A zoom reaches the rows in sight first; the rest wait until they come near.** Every row of
  every built conversation reads the zoom, and the stack isn't lazy (above), so ⌘+ built and
  measured every loaded row of the chat on screen and of the seven kept out of sight before
  anything changed: about 0.77 s a step on a Debug build with 98 rows on screen and 59 in kept
  chats (`USUALBOT_ZOOM_BENCH`, December 2026), and 1.0–1.35 s on the developer's own chats.
  Now `StagedZoom` (on every `.row(of:)`) holds a row at the zoom it was laid out at, and the
  stack offers it the width it was laid out at (`RowAnchor.heldWidths`), except the rows within
  half a screen of sight, and further by as much as a step down shrinks the rows: a kept chat
  shown after steps from 150 % to 80 % shrinks to about half, and rows held beyond half a screen
  came into sight with nothing moving to let them go (`ZoomStage.nearSight(from:to:)`). `KeptZooms` (in `HeldWidth`) holds each kept chat whole until it's
  shown, when its rows near sight take the zoom as it appears. 300 ms after the last press,
  `ZoomCatchUp` lets go of the rows within a screen and a half of sight, once; the rest go as a
  move brings one within a quarter screen of sight, a screen and a half's worth at a time, in
  that move (`TranscriptScrollView.sightMoved`). Each let-go lays the whole conversation out
  again, whatever it lets go, so there are few. A reload, or another column width (a resize, a
  side panel), lets every row go. Not the column a press makes: the sidebar takes the zoom a
  layout pass after the conversation, so where the pane narrows the column (150 % in a 1456 pt
  window) the press offers it twice, 1066 then 996 pt; until the press's frame is committed
  (`RowAnchor.settleColumn`), the last width is the column. Counting both as a change rebuilt
  every row at 150 %. A row the last layout didn't place is new to the stack (a far
  jump's window, a lot added below it, the newest page the way back builds) and takes the zoom
  as it's built; holds of rows gone from the stack are forgotten, or they came back at the old
  zoom. A lot below a far jump's window waits two refreshes after a let-go
  (`ZoomStage.lotWait`), so one scroll step doesn't lay out both. Traps: a hold changes the environment only, never the views:
  a wrapper `Layout` around a row of several views (a date over a message, the cards at a
  chat's end) made them one, sized and placed by its first, and the rest were drawn over it; a
  value set from the zoom must be one `AtZoom` holds (dynamic type size, `windowZoom`, the
  default font, `messageTextSize`), or held rows take it at once; and a row's body changes no
  observed state (a row is let go by its own signal, from outside an update). Measured in the
  test process (`StagedZoomBench`, eight kept chats each that long, main thread only, Debug,
  on a shared and busy Mac, so ±50%): with every row of 100, 300 and 800 messages a chat built
  the first frame took 211, 706 and 1,827 ms (1,475, 6,686 and 21,074 unstaged), then one pause
  of 25, 145 and 201 ms; scrolling to the top afterwards stops 37–55, 150–210 and 180–330 ms at
  each let-go, where a plain scroll step there takes 3–10, 15–30 and 35–95 ms. As a chat opens
  (its newest page, then 12 rows, in each of the eight) the first frame takes 46 ms. In a far jump's
  window of 100 and 300 rows, a wheel step takes 7 and 13 ms, one with a let-go 49 and 90 ms
  (longest 67 and 101), one with a lot 9 ms. The cost a kept chat defers is paid as it's shown:
  a switch after a zoom took 149 and 438 ms with 100 and 300 messages built in each chat, where
  `main`, which pays it in the press (3.0 and 12.8 s), switched in 21 and 49 ms; with each chat's
  newest page only, 25 ms against 8. Bringing them to it at quiet moments is in the improvement
  ideas.
  `ZoomCatchUp` is one for the app; tests give their windows their own (`zoomCatchUp`). Left over: past about 100
  rows a let-go costs more than 100 ms in a Debug build, as any update of a long conversation
  does: SwiftUI updates and places every row of it. Not measured on screen, in a Release build
  or on the developer's chats.
- **Tests: two demos made at different times aren't the same chat.** `AppModel.demo()` dates
  every message from `now`, and a date line goes on the first message of each calendar day
  (`DateLabels`). A demo made a minute later moves a message just before midnight to the next
  day, and the date line (24 pt at 125 %) to another row. A test that lays out a second window
  of a demo to compare row heights with makes both from one `now` (`StagedZoomFarJumpTests`):
  otherwise it fails only on a slow run at one time of day, as two rows swapping a date line.
- **Tests: CI's screen is 1024 × 768.** A window asked for taller comes out 674 pt high there
  (content 622), whatever the test asked for, and the main window's chat then shows 203 pt
  between the bars over its top and bottom (insets 60 and 359). A row "inside the window" can sit
  under those bars, and a click on it goes to them: `PictureViewerWindowTests` clicked its chart
  there and waited out its limit (December 2026). Check what the chat shows (its insets), and
  give a window test a frame that fits that screen, so here and CI lay it out the same.
- **Tests: scroll a Mac transcript as a hand does, not by moving its clip view.** A chat that
  follows its end puts any move that isn't by hand straight back (`correction`): `clip.scroll(to:)`
  is taken, then undone in the same pass. Whether it follows depends on where the chat opened: Ops
  in the demo opens at its NEW line only if its unread replies don't fit, decided at the first
  report, before the bars under the chat have taken their room. On a developer's Mac (25 December
  2026) they fit (the line's row at 1,023 pt, the end at 668), so a test moving the clip waited out
  its 6 minutes; on CI it passed, and why it opened otherwise there wasn't checked. Use
  `startLiveScroll`, `scroll(toOffset:)` and `endLiveScroll` (`FarJumpTests`,
  `PictureViewerWindowTests`) for a bounded number of turns. Whether the keys or VoiceOver are
  pulled back the same way in such a chat hasn't been checked.
- **Tests: a Find bar opening in one window takes the keyboard from a field in another.** The
  bar asks for focus as it appears (`@FocusState`), and in the test run's windows, none of them
  key, SwiftUI then unfocuses Find or the message box in any other window (seen between two
  `StagedZoomFarJumpTests` windows, December 2026). A test of what keys do in a field across
  awaits then typed into nothing, or waited out its time limit for Find's field
  (`FarJumpTests`), whenever another suite's Find opened meanwhile. Such tests, and tests that
  open a Find bar in a window, take `.focusTurn`, one at a time. Whether it happens between two
  of the app's windows, one of them key, hasn't been checked.
- **Tests: SwiftUI's field editor is one for the process.** Two windows' `TextField`s share it,
  unlike plain `NSTextField`s, which each keep a window's own. `FarJumpTests.theEndKeysInTheMessageBoxStayTheBoxs`
  held that editor across `pass(0.3)` and then read its string: alone, and in the full suite
  after `FarJumpTests`' earlier serialized tests had already run past the message-box suites, it
  still showed this box; filtered with `MessageBoxWrapTests` it showed that suite's paste
  (December 2026). Read the editor before the wait, while this field still has it.
- **An `NSTextView` hears of every view's frame change.** Until it finds a clip view to fill, a
  text view observes `NSViewFrameDidChange` from any view (`_anyViewFrameChangedWithNotification:`,
  read from AppKit's disassembly on macOS 27.3): for each, it asks `_shouldAcceptClipView:` (its
  superview, or its enclosing scroll view's clip), and on a yes watches that clip alone and, as
  the clip resizes, sets its `minSize` to the clip's size and resizes itself to fill it, as a
  scroll view's document does. A message's text is never that: it isn't resizable, SwiftUI sizes
  it. Until then each view SwiftUI moved was told to every message's text view in the window:
  with eight kept chats of 300 messages, a zoom's let-go took 600 ms in a Debug build, almost
  all of it there. `SelectableTextView` drops that observation as it joins a window, and its
  holder stops posting frame changes. Neither touches wrapping: the text container's width
  follows the text view's own frame notice (`widthTracksTextView`), which the container itself
  observes, and `MessageTextFrameTests` checks wrapping, a selection's Reply button, a link and
  Find's marks after a resize, a narrower column and a zoom. The holder's line alone keeps about
  half the gain (300 messages a chat: let-go 160–205 ms with both, 460–520 with the holder's
  alone, 910–1,020 with neither). A text view of another kind in a long list needs the same.
- **A chat at rest keeps its opening page.**
  A chat opens on its newest 24 rows and does not fill further: `mayFillEarlier` is false.
  Filling to 150 at the bottom built hundreds of rows, and every change re-ran their bodies
  (0.14.0, iPhone stalls). On the Mac a chat at its end gives rows beyond the kept screens
  back, as before #374. A fling to the top of what's built ends on Load earlier
  messages, and nothing more arrives above until that button is pressed. A press builds 72
  shown rows, and the rows on screen keep their place. Loading shows only after that press.
  On iPhone a press adds rows above and `ConversationScrollState` moves the offset by the
  growth; that move runs only while `isScrollingByHand` is false, because setting the position
  from code ends a fling. The first measure is not the last: a picture pile is a placeholder,
  then its own size, and clearing the wait after the first height let the rows on screen jump.
  Later growth of the held row's place (`earlierAnchorMoved`) moves the offset again, at rest
  or once a scroll rests. Leaving the chat cancels the fill's wait: the tracker outlives the
  view, and a cancelled wait left in place kept the next visit from filling (iPhone Simulator,
  December 2026).
  The Mac moves nothing (`WholePixelStack`). Later
  rows below a far jump still come in as you scroll down (`nearsBottom`).
- **On iPhone, geometry after a move can still carry the old offset.** `position.scrollTo` lands a layout
  later, so the next `onScrollGeometryChange` may report the new height with the offset from
  before the move. The next fill lot or press waits until the move is reported (`movingAbove`).
  The Mac makes no move for rows above, so it has nothing to wait for. A correction while a
  scroll is under way is refused (`isScrollingByHand`), so a stale offset during a fling cannot
  cut the momentum. No bench looks for that jump on iPhone: `USUALBOT_SCROLL_BENCH` is the Mac's.
- **On iPhone a bar's room over the conversation must come in one step.** Animated with the bar,
  the inset grows a frame at a time, and each frame's height is reported a report before its
  inset. Following the end, the policy then reads the chat as a few points short and restarts its
  glide on every frame: the chat at its end jumped down and back by up to 15 pt on single frames
  as the old call bar came in at the top (12 fps clips missed it, 25 fps caught it; December 2026,
  Simulator). Read a little way up, the chat stayed still. So the call's tray in the message box
  takes its room at once and animates only its look (`TrayAbove`, `grows: false`): it fades in
  place, and the chat goes to its end when the room lands (below). Find's bar
  still animates with its inset.
- **On iPhone, room that comes in one step reaches the chat a report after its height.** The scroll
  view reports the smaller height (544.3 → 498.0 pt) first, and the glide to the new end asked for
  then can't go past the old inset: it doesn't move, and the scroll view stays `.animating`. The
  inset lands about 25 ms later, in a report that changes nothing else, so a viewport without the
  inset never heard of it: a call started at the chat's end left the newest 46 pt under the tray
  for the whole call (December 2026, iOS 27 Simulator, traced in the scroll geometry's transform).
  While the tray's room is coming or going (`callTrayShown`; a 500 ms mark), a separate watch
  on the inset sends the chat to its end in one frame (`oneStepRoomLanded`); `!isAnimating`
  can't be the test, as the glide it couldn't make stays `.animating`. Don't put the inset in
  `ConversationViewport`: every report then carried it, the keyboard and a growing draft
  change it too, and keys up at the end, a three-line draft and a short chat with the keys up
  jumped where `main` glides or stays (December 2026, frame by frame against `main`). The Mac
  has no such watch. Read further up, the same height change must not go through
  `keepingBottom`: that kept the bottom line, so a call pushed the reading up by the tray's
  46 pt and left it there. The mark skips that keep for the tray only, and puts the reading
  offset back if the scroll view already moved; the keyboard still keeps the bottom line
  (`theBottomLineJumpsWithTheKeyboard`). The mark covers the tray going as well as coming,
  and goes when it's overdue, so it can't stay set.
- **The Mac's call tray moves the chat a frame behind the box.** The chat's room comes from the
  measured composer height, reported after the frame that grew it, so during the 0.25 s growth the
  newest message's gap to the tray runs up to about 9 pt short or long (traced in Debug,
  December 2026), and it settles up to 1 pt off, because the conversation corrects only
  past 1 pt. Animating the pane's `calling` instead moved the box in one step: the box is outside
  that animation's tree. Unclipped, the growing tray drew over the chat above the box, and a
  removed one slid down under the box's row as it faded.
- **On iPhone a move made under a finger doesn't hold.** The drag puts its own offset back on the
  next frame, so a move asked for mid-drag landed and was undone. Older rows are no longer added
  by a scroll: nothing fills in at rest, Load earlier messages
  adds rows only at rest, and `update` returns
  no offset correction while `isScrollingByHand` is set. A press while coasting waits for rest.
- **Nothing that changes every frame of a scroll may reach a view's body.** `ConversationScroll`
  kept its whole `ConversationScrollState`, offset included, in `@State`, so its body ran once a
  frame (1,884 times in a 30 s trace) and redid the jump button, toolbar preferences and command
  handlers each time. The state now lives in an object SwiftUI doesn't watch, and the body reads
  only `ConversationChrome`, which changes when the way back, its dot or the kept space do. Total
  SwiftUI update time while scrolling the long demo fell by about a third. Check a change here
  with the SwiftUI template in Instruments. The developer's own chats still scrolled at 17–30 fps
  in a screen recording while the demo stayed near 60: what a real chat's rows cost on every
  frame, which is why the Mac's conversation left SwiftUI's scroll view (below). Adding a page of
  30 older messages stalls 400–600 ms, nearly all of it SwiftUI making and laying out the rows
  (`NSTextView` creation about 9%, building the attributed string under 3%).
- **A focused value read in a big view builds that view again on every frame of a scroll.** While a
  text field has the keyboard, SwiftUI tells each `@FocusedValue` reader again on every frame,
  changed or not. The message box read `shellHasFocus` and was built about 200 times a second: 72–74%
  of the main thread's frames missed in the long demo chat, against 1–5% without (December 2026,
  Debug). `ShellFocusWatch` reads it now, in a view that draws nothing, and writes to the box's
  state when it changes. `ConversationUpkeepTests` counts the readers.
- **Not yet seen running: the Mac's chat rail over the conversation** (`ChatRail`, December 2026).
  It's a SwiftUI overlay above AppKit's scroll view, outside the messages' hosting view, with
  `tip` rather than `help`. Unverified: that a wheel scroll with the pointer on the rail still
  scrolls the conversation, and that the rail costs nothing on a scroll's frames. Check both with
  `USUALBOT_SCROLL_BENCH` before building on it.
- **Not seen yet: the Mac's opening at the NEW line** (December 2026). Seen in the demo: a taller
  load, a width change, Page Down and the arrows. Not seen: VoiceOver, a selection dragged past
  the edge, and a reply coming into a pinned chat kept out of sight.
- **Selectable text scrolls the chat as it's resized.** AppKit keeps an `NSTextView`'s first line
  in sight when its frame changes. That moved the conversation when a message above grew or the
  window was resized, and let the opening's row go. `SelectableTextView` refuses that scroll while
  it's resized. AppKit doesn't do it off screen, so the test asks for it as AppKit does.
- **The Mac's grouped `Form` builds every row.** 120 switch rows took about 450 ms, against 60 ms in
  a `LazyVStack` inside the section, so the Skills page lays its rows out itself on the Mac.
  iPhone's form is lazy already.
- **Judge speed on a Release build.** A Debug app (`-Onone`, the previews debug dylib) used 25–38%
  CPU to animate one working avatar that Release draws for nothing, and resized about six times
  slower. Profile and dogfood Release.
- **The Mac's conversation scrolls in AppKit's scroll view, not SwiftUI's** (`TranscriptScroller`,
  December 2026). SwiftUI's `ScrollView` moves its content from the main thread, between whatever
  else the window is doing. Scrolling the developer's own chats on a 60 Hz display, 22–30% of
  frames came late at 61–85% of a core; an Electron chat app, measured the same way as the
  yardstick, missed 0–0.2% at 36–40%, and a bare AppKit text view 0–2% at 13–19%. AppKit moves
  its scroll view from a thread of its own, which keeps time while the main thread is busy. The
  messages are still SwiftUI, in a hosting view inside it. Prototypes with 300 rows said where the
  cost was. A SwiftUI `ScrollView` over a `VStack` of plain text missed no frame; with the app's
  rows it missed 63–91%. `LazyVStack` missed 6%, `List` 25%, and an `NSTableView` hosting each
  row 19–28%, so laziness and cell reuse cost more here than they save. Added to plain rows one
  at a time, a text view in each row missed 4.6% of frames, `onHover` 6.8%, `contextMenu` 15.6%,
  and an AppKit tracking area 0.2%.
- **Whatever makes AppKit ask the main thread stops the scrolling thread for it.** Each of these
  took the conversation back to main-thread scrolling or cost every frame of a scroll, and none
  shows as an error:
  - A hosting view as the scroll view's document. It sits inside a plain document view.
  - The hosting view's safe area, which it works out on every frame (`safeAreaRegions = []`).
  - What AppKit counts as drawn. It prepares a stretch around what's shown and stops the
    scrolling thread to ask for more: scrolling 2,400 pt a second, 4.8% of frames came late with
    its own stretch, 2.4% with half a screen each way, 0.5% with two screens and none with the
    whole conversation (`TranscriptDocument.prepareContent`). That stretch doesn't grow with the
    document, so it's set again with the document's frame.
  - Cursors. On every frame of a scroll the window asks every view under the pointer which
    cursor to show, through all of SwiftUI's: a fifth of a core. They're off while a scroll runs.
  - `help` and `onHover` on anything inside. `help` alone took scrolling 300 short messages from
    8% of a core to 30%. Messages use `tip` and `onPointer`, and the knob is AppKit's
    (`TranscriptKnob`).
  - The number of AppKit views. AppKit goes through every one inside on every frame, about 3 µs
    each, so a message keeps to as few as it can.
  - Views that draw themselves and don't clip. Since macOS 14 a view isn't clipped to its bounds
    unless it says so, and every `SelectableTextView` in the conversation was asked to draw on
    each pass: about 34,000 times a pass against 131 with `clipsToBounds`, and 57–60% of a core
    against 39–44%.
  - A scroll view that takes scroll events itself, unless it says
    `isCompatibleWithResponsiveScrolling`.
  - Not tried: the window's `.windowBackgroundDragBehavior`. AppKit's walk for the regions a
    window drags by was about 12% of main-thread time while history loaded.
- **The messages' hosting view is a SwiftUI of its own, and these don't cross into it:**
  - The environment. It takes over the conversation's whole environment as one value
    (`handsOnEnvironment`), which is new whenever anything in it is. Two other ways failed. A
    representable's `context.environment` is new on every update, so every view inside that
    reads the environment checked it again: 33 ms of a 48 ms update. A copy from
    `@Environment(\.self)` is new only when a value its own view read has changed, and the views
    that read this one are in the other hosting view, where SwiftUI doesn't count their reading.
    It kept up with some changes (the zoom level) and not others: a chat built before VoiceOver
    or another accessibility client connected never heard that one had, and SwiftUI makes no
    accessibility elements where the environment says none is on, so its messages were missing
    for VoiceOver. `TranscriptScrollerTests` holds that. Values the inner hosting view sets for
    itself are replaced by the window's; none has been seen to matter.
  - Size. The hosting view doesn't size itself (`sizingOptions = []`): its root measures the
    messages at the width it has and tells the scroll view, which sets the frames. The clip view
    says when it moves and not when it's resized, so a new width is taken in `tile()`; without
    that the messages kept the old width after the window was resized and no longer followed
    the end. A chat kept out of sight takes a new width when it's next shown, or every kept
    chat would wrap its messages again on each frame of a resize.
  - Animations started outside it. The found message's highlight is animated inside.
  - Clicks. The messages take their own, so the conversation hears of one through an event
    monitor.
  - `onScrollVisibilityChange`. It looks for a SwiftUI scroll view, finds the hosting view, which
    is as tall as the conversation, and says once that everything is in sight: widgets scrolled
    away never stopped. `onInSight` asks the conversation instead (`ConversationInSight`).
  - State written during layout. The scroll view says what it shows while SwiftUI lays out, so
    what it tells the messages (where the pointer is, what's in sight) goes a run-loop turn later.
- **A message's words are drawn near the screen, not wherever AppKit counts as prepared.** With
  the whole conversation counted as drawn, every text view would draw all its words at once.
  `SelectableTextView.visibleRect` answers with the part of it near what's shown
  (`TranscriptScrollView.shownRect`): the screen, 800 pt each way for a trackpad scroll AppKit
  carries on with while the main thread is busy, and as far back as a wheel's glide still shows.
  About 20 MB more than before, 5% of what the app holds.
- **A mouse's wheel is scrolled by the app, on the main thread** (`TranscriptWheel`). A wheel sends
  lines with no phases, which AppKit scrolls from the main thread in jumps. The conversation
  eases each move over the next refreshes (`WheelGlide`), handed to Core Animation so a late main
  thread doesn't show, and carries a steady turn on for a fifth of a second while earlier
  messages are built (`carryOn`). A trackpad's scrolls have phases and stay AppKit's. A display
  link's callback came late one time in eight while history loaded, by up to half a refresh, and
  a move shown from such a time landed a refresh early or late: a doubled or a frozen frame. A
  callback's times now count only when they fit the refreshes heard so far (`RefreshClock`). All
  of it was measured with made-up wheel events: no real mouse was tried,
  and one whose driver smooths its wheel may send something else.
- **A trackpad scroll still stands still for a frame now and then while history is built.**
  AppKit's scrolling thread waits out a main-thread commit that changes the document. Scrolling
  up through history for 8 s on a real gateway showed 2–4 single frozen frames in about 470
  (0.4–0.9%), and 5 in 220 further back than a wheel had already been; the demo showed 1–7, at
  any speed and with any content, and a wheel none. Smaller lots make more commits and bigger
  ones longer commits (`TranscriptWindow.page`). Not solved.
- **Rows stay where they were put, and earlier ones go above them** (`WholePixelStack`,
  `RowAnchor`). A stack that starts at its top moves every row down for a row added above, and
  the scroll view moves as far back. Nothing changes on screen, but every message's views and
  layers are placed and sent to the window server again, so scrolling up stopped for longer at
  each page the more of a chat was built. The stack starts a million points down its own space
  and holds the row at the top of what's in sight. Each row takes whole pixels of height:
  without that, rows under a picture sat a fraction of a pixel off and moved against each other
  when more came in. The hosting view's accessibility frame is a million points tall for it,
  which nothing has been seen to mind.
- **The row stack is measured and placed at different moments, and must answer the same at
  both** (`RowAnchor`). SwiftUI asks `WholePixelStack` its size, keeps the answer, and places the
  rows later, as it draws. Where the first row goes depends on which row is held still, which
  changes as the conversation moves. Held for one row when measured and another when placed, with
  a row between the two changed in height, the rows land off the space SwiftUI kept for them, and
  SwiftUI doesn't measure again. A move made after the stack is measured now counts once its rows
  are placed (`RowAnchorTests`). What led there: one opening of the demo in about 130 showed the
  chat's last 115 pt under the message box, with the knob at its end, and it stayed so. That
  opening wasn't caught again, so it isn't shown that this was its cause.
- **Speed on the Mac against the Electron app** (December 2026, signed Release build on the
  developer's gateway, one 60 Hz display, made-up events). From the mouse going down to the chat
  drawn, with the button held 100 ms as a hand holds it: 112–116 ms against 212–220, because a
  chat opens as the button goes down (`OpensOnPress`). With no hold: 120 ms against 110–113. A
  wheel scroll showed no frozen or doubled frame, and a trackpad scroll 2–4 in about 470 while
  history was built (the entry above) and none after, against 1. Scrolling took 16–18% of a
  core, 32–43% while history loaded. Not checked: a real mouse or trackpad, a 120 Hz display,
  VoiceOver itself (its tree was read through the accessibility API), Reduce Motion, and a file
  dropped on the conversation.
- **Measuring changes what's measured.** Three ways it did:
  - Recording the window, which the switch timings above are made from, sets
    `isWindowSharingIndicatorVisible` in the environment, and every hosting view in the window
    then does more when focus moves, as it does on each switch. Six chats kept, a switch took
    62–67 ms of main thread while recorded and 56 ms when not. While the messages had a stale
    copy of the environment (`handsOnEnvironment`) they never heard of the recording, which made
    that build look 8 ms faster on a held click (104–108 ms) and no different unrecorded.
    Compare builds under the same recording, and take small differences from the main thread's
    own time.
  - A harness that moves the window through System Events connects an accessibility client,
    and SwiftUI then keeps accessibility elements for everything: in the demo, bringing the
    window to the front took about 88 ms of main thread with one connected and 68 without.
  - `USUALBOT_SCROLL_BENCH` counts the main thread's frames, which stopped being what the screen
    shows when AppKit took over the scrolling. It turns a wheel only: AppKit reads a trackpad's
    gesture from its own events, and ones handed to the scroll view move nothing. In the demo's
    long chat the main thread missed 5% of frames while history was built and 1% after.
- **Selectable text costs an AppKit view per `Text` on the Mac,** and SwiftUI hit-tests them on
  every pointer move: about half that work in a long chat. On the Mac, `MarkdownView` puts a
  reply's paragraphs, headings, list items and quotes in a row into one `NSTextView`
  (`MessageText`, built by `RichText`), which is also what lets a drag select across them and
  Reply read the selection; SwiftUI's `Text` exposes neither. Each table cell and code block is a
  `MessageText` of its own (`RichText.cell`, `RichText.code`), so its words take the I-beam and a
  drag selects part of them, as prose does; media stay separate views. TextKit puts the line spacing under a paragraph's last line too, so paragraph
  spacing is the block (or list item) spacing minus `Theme.messageLineSpacing`; its line height for 15 pt SF is 18 pt against
  SwiftUI's 19, so Mac lines sit 1 pt closer than iPhone's. On iPhone the paragraphs and headings
  are still one `Text`, whose gaps are blank lines in a small font because `Text` ignores
  `NSParagraphStyle`. `MarkdownView.blankLineSize` works the font out from the line spacing; a
  fixed 2 pt one, sized for 4 pt line spacing, left iPhone paragraphs 5 pt apart against 8 pt for
  everything else. Change the spacing and compare a reply before and after.
- **`MessageText` sizes itself with a second layout manager on the same text storage.** Measuring
  with the shown one would rewrap the view SwiftUI is drawing. Widths are cached until the text
  changes. It compares `MessageTextContent`, not
  the attributed string: colours are made fresh each build, so comparing strings would reset the
  text, and the selection with it, on every update.
- **A link in a Mac reply holds characters that weren't written** (`InlineLink`, December 2026).
  Its icon is an attachment (U+FFFC) and a word joiner (U+2060) ties it to the label, so the text
  view's string is "￼⁠#128", not the address. Anything that reads `string` or `textStorage` for
  words must go through `WrittenText` (Copy, Reply's quote, Find's marks) or `spoken` (VoiceOver):
  a new reader that takes the storage as it is copies or finds the label. Three traps met building
  it. `linkTextAttributes`'s underline covers the whole link, icon included, so the underline is
  drawn by the view (`drawLinkMarks`), under the label only. TextKit 1 didn't place the icon where
  `cellBaselineOffset` said: cap-height icons sat 0.8 pt low and the two centring rules moved it
  0.5 pt apart instead of 1.3, so the icon finds its line's baseline itself as it draws. And an SF
  Symbol image drawn into a box squeezed narrow symbols (the merge arrow came out 4 × 9 px), so it's
  drawn at its own size, centred on its alignment rectangle; its box is as wide as its ink, which
  is measured from pixels, since a narrow arrow's image and alignment rectangle are both wider.
  A shortened label sits in a left-to-right isolate (U+2066 … U+2069), or "#128" reads "128#" in a
  right-to-left paragraph; VoiceOver gets a zero-width space for each, so its ranges still hold.
  Not fixed: in a right-to-left paragraph TextKit 1 gives a label's glyph rectangles across the
  words around it, so the underline runs past the label there. Measured on 2x renders, not the app.
- **On iPhone a reply's links are still SwiftUI `Text`.** The stored string holds the same
  replacement character, joiner and isolate as the Mac, and the view swaps the character for the
  symbol image, padded to one slot: bearing, the widest ink, and the gap. `Text.Layout.Line.origin`
  is the baseline, so the touch band is centred on `typographicBounds.rect`, not on the baseline
  plus half the height. Touch reads the rectangles the renderer last drew; a reply still being
  written can lag one frame. `Text.customAttribute` is what puts each link's mark on the layout:
  the same mark set only on the attributed string never reached the renderer. `.accessibilityHidden`
  and an accessibility label both left `Text`'s own static text, isolate marks and all, so a
  marked run is drawn without `.link` and `accessibilityRepresentation` is the cleaned words.
  Link elements on the UIKit touch view reached the tree for some links and not others, even
  when that view had built every one; each link is a SwiftUI element on its rectangle instead,
  rebuilt when the renderer writes the rectangles. A page label in a narrow table cell still wraps at
  `breakable`'s points (`docs.` / `example.com/` / `write`).
- **A text view's selection is the conversation's selection.** `SelectableTextView` clears its
  selection when it gives up first responder, so clicking another message or the box lets go of it
  as a web page would (except while its Reply field is open, `holdsSelection`), and a right-click outside the selection returns no menu so the message's own
  React/Reply/Copy menu shows.
- **A text view owns the pointer over all of itself,** whatever SwiftUI draws on top: it lays an
  I-beam cursor rectangle over its visible part and sets the I-beam again on each move, so a
  `pointerStyle` on an overlay shows only until the pointer moves. `SelectableTextView` is told
  where Reply sits (`button`) and gives that area the pointing hand in both places; the
  text view with the selection is first responder, which is how the text view above it, which the
  button can reach over, finds it. The cursor rectangles have a test; the pointer itself wasn't
  watched in the running app.
- **A link in a SwiftUI `Text` on the Mac shows the I-beam, not the pointing hand,** because
  `messageTextSelection()` makes the `Text` a selectable text view and `pointerStyle` can't be set
  on part of it. Paragraphs, lists, quotes and table cells avoid it by being `MessageText`. Any new
  reply block that can hold a link needs the same. The pointing hand itself wasn't watched in the running app (the
  tests check the text view's cursor attribute, click handling and layout; the layout was also
  rendered off-screen in light and dark).
- **Anything that asks a scroll view its size measures every message in it.** `safeAreaBar`
  asks for the conversation's minimum on each update, and so does the window for its minimum size:
  about a fifth of switching chats. `ConversationScroll` sits in `TakesOfferedSize`, which answers
  with the space offered and measures only for an ideal size.
- **On iPhone a bar over the conversation that asks for more width widens the whole pane.** The
  old call bar's row needed 408 pt on a 402 pt phone: the conversation and the message box took 408
  too, so every message re-wrapped and the chat jumped when a call started and again when it
  ended. The Mac's `safeAreaBar` keeps the pane's width in tests, with or without a navigation
  stack, so only the phone shows it. Host a pane's bars with `paneBar`, which gives them exactly
  the pane's width and clips at its sides; a bar clipped there is still a bug to fix in that bar.
  The call's tray is inside the message box now, which `paneBar` holds, so it can widen the box
  instead: its row (`CallBarRow`) answers with the width it's offered, whatever its children ask,
  and gives way by construction (bars to three, the spacing, the picture, the time to its digits).
- **An `.id` on a pane's content reaches what's modified onto it.** `ThreadPane` and `RoomPane`
  give the transcript its chat's ID, then hang the header and message box on `content` as
  modifiers (`chatBars`). Bare, the ID rebuilt those too on every switch: every NSView in the box,
  about a quarter of switching chats. The ID sits inside a `ZStack` of its own, and the box now
  lives across chats, so what it shows for one chat has to follow `conversation` / `chatID`:
  per-chat loads go in `.task(id:)` with the chat in the key, per-chat state is reset or keyed,
  and `.transaction(value:)` stops the next chat's text and cards animating in.
  `USUALBOT_SWITCH_BENCH` measures switching. Most of what's left is laying out the new chat's
  messages, whose stack isn't lazy (above). `ThreadPane` now gives each transcript its identity
  through the `ForEach` of kept chats (below); `RoomPane` still uses the `.id`.
- **Kept chats must compare equal when nothing they show changed.** The Mac keeps the last eight
  chats' transcripts built (`RecentChats`), so going back to one shows it instead of building and
  laying out its messages again. The first try
  saved only 17 ms of a 250 ms switch: anything handed down as a closure compares unequal on
  every update, so SwiftUI ran the body again. `jumped` re-ran every kept `TranscriptView` and laid
  its messages out again; `quoteSelection`, a closure in the environment, re-ran every paragraph's
  `MessageText` (about 240 a switch) whenever anything above it changed; `ChatThread.newLines`,
  set on every open, redrew the chat when the line hadn't moved. `KeptTranscript` and
  `TranscriptView` are `Equatable` and leave `jumped` out, `MessageActions` compares by its
  `owner`, `QuoteSelection` is a value, and `newLine` changes only when the line moves. Before
  handing a kept chat something new, check a switch with `Self._printChanges()` and the bench's
  `recent` lines. On the developer's gateway (November 2026, 1,520 × 900 pt window), going back to
  one of three chats took 117–133 ms instead of 233; opening one that wasn't kept took about as
  long as before. A layout around a scroll view needs its own `explicitAlignment` answers
  (`TakesOfferedSize`): the default placed the scroll view to find them, which measured every
  message of every kept chat. The hidden chats still update: their widgets stop
  (`conversationSight`), a secret typed into a card goes, and VoiceOver neither reads them nor
  hears their cards. A chat you go back to stays where you'd scrolled to. Rooms aren't kept: their
  transcript is built from `RoomPane`'s state for one room. Not measured: a reply running in a
  hidden chat.
- **A kept chat is hidden by AppKit, and a switch changes nothing SwiftUI would tell it about.**
  Hidden by SwiftUI, with its opacity or its place in a `ZStack`, a switch put both chats' scroll
  views into the window again (11 ms) and reached every message, and each chat kept cost every
  switch 6–15 ms, so three were kept. Now each conversation's scroll view hides itself when its
  `ConversationSight` says so, and a switch updates neither chat's messages. Each kept chat's
  hosting view is still laid out on every switch, as SwiftUI lays out every hosting view in a
  window when focus moves: under a tenth of a millisecond each on the developer's gateway. In the demo
  (December 2026, optimized build) a switch's main-thread time went from 114 ms to 73, and from
  218 to 98 with the chats' history loaded; each chat kept now costs a switch a millisecond or
  two, so eight are kept, at 10–20 MB each. Count `updateNSView` on a switch before handing a
  kept chat something new. What had made it fire on every switch:
  - environment values that hold closures (`roomEditing`, `readMarking`, `botEditing`), which
    never compare equal; they compare by what they mean now;
  - `.scrollEdgeEffectStyle`, which is new on every update and which a code block's scroll view
    inside the messages reads;
  - the chat's contact, whose preview, unread count and activity change as it works
    (`Contact.inItsConversation` leaves them out);
  - rows compared by closures (`ItemView` is `Equatable`).
- **What reaches every kept chat on a switch costs once per kept chat.** Found in December 2026
  with the demo's long chats (optimized build, visible window), where going back to a kept chat
  took 142 ms:
  - The open-file action and the Bot directory went into the environment as closures, which
    never compare equal. `FileOpener` and `BotDirectory` now compare by what they mean.
  - History, recent chats and the scroll knob were `@State` changed in `onChange`. Each change ran the
    body a second time, with nothing new to draw. They're `Unobserved` now, and the body reads the
    next value itself.
  - The Mac message box was a `safeAreaBar` over the whole stack, and its height differs from chat
    to chat (a notice, a goal, queued messages). So each switch gave every kept chat a new safe
    area. The box is now an overlay, and each conversation keeps the room its own chat's box last
    needed (`leavesRoomForComposer`). The header kept its bar, because it's equally tall in every
    chat; drawn as an overlay, its soft scroll edge came out shorter.

  Together these cut the switch to about 110 ms. Without any transcript, message box, header or
  menu commands, a switch still takes about 40 ms: the sidebar and the window.

  While SwiftUI hid the kept chats, each cost every switch 6–15 ms (see the entry above for what
  ended that), and these didn't change it:
  - a fixed message box height for hidden chats (`composerRoom`);
  - leaving the pane's own environment values off the kept transcripts;
  - shrinking hidden chats to zero size, which made showing one again slower.

  Opening a room replaces `ThreadPane`, so every kept chat goes with it. Keeping the pane built
  and hidden under the room kept them, but made switches to and from rooms about 40 ms slower, so
  it was left out.
- **A kept chat must not read the message box's height from a shared, observed object.** On
  the Mac the kept chats share one box, and each leaves room for its own chat's box under its
  conversation. A height is filed with the chat it was measured for (`ComposerMeasure`,
  `ComposerRooms`) and reaches each kept conversation as a value. When they read one observed
  object instead, a chat you went back to could keep the last chat's room. A Debug log showed
  their bodies running inside the write of the new height and reading the old one; Observation
  tells before it stores. That nothing ran them again afterwards is a reading.
  - **Measures taken before the bars report the new chat are dropped** (`settled`). Until then
    the room above the box is still the last chat's (`ShowsOverComposer`). The settled measure
    that follows carries the full height, so nothing is lost.
  - **Not fixed:** state in the box that resets in `onChange` one update after a switch (the
    edit, dictation, the bars shown in full) can make a settled measure wrong for one update. It
    corrects itself, unless you switch away inside that update: then the chat is off until its
    next visit. A bar appearing inside a chat is first measured with the old top padding, as
    before.
  - **Not verified:** a build with an unused log in it never showed the fault, and nobody knows
    why. A switch between two chats of equal height relies on SwiftUI running the transform again
    when only `settled` changes; only `ComposerRoomTests` backs that. That test passes on `main`
    too, so it guards the wiring; the on-screen run is the proof.
- **Opening a chat is SwiftUI building its rows, not text.** Measured in December 2026 with
  the switch bench, which counts in whole frames (about 17 ms). Opening a chat that isn't kept
  took about 200 ms; Ledger, with three rows, took 183 ms:
  - **Text is small.** Making, filling and measuring the AppKit text views was 1–21 ms of an open.
    Markdown is cached after the first open. Drawing replies with SwiftUI's `Text` timed the same,
    so a different text renderer, web view included, wouldn't help.
  - **The rows' own views are the cost.** With each row swapped for an empty frame, Ledger opened
    in 66 ms instead of 199. With no rows, the scroll view alone came to 50 ms. Bot replies were
    the most expensive rows.
  - **A smaller first page is slower.** Opening with the newest 4 or 2 items instead of 12
    (`TranscriptWindow.first`) took 181–201 ms instead of 173–176: a page that doesn't fill the
    screen adds earlier messages in the same switch, a second layout.
  - **What every row builds in advance is about 12 ms of an open, with no part worth taking out.**
    The right-click menu, the pointer tracking and the VoiceOver actions together; each alone is
    within the bench's noise. The hover bar is already built only while shown.
  - **The message box area is about 35–50 ms** of an open or a switch.
  - **Without the conversation and the box, a switch takes 33–49 ms:** the sidebar and the window.
  - **Hosting each kept chat in its own `NSHostingView` didn't help by itself.** A prototype with
    AppKit showing one and hiding the others left a switch to a kept chat at about 100 ms, and
    183–220 ms with eight kept: SwiftUI still told every chat about the switch. What helped
    was a switch that reaches no chat's views at all (the kept chats above).
  - **Small fixes are under one frame.** `OpenPanelWidth`, a preference, took about 8 ms of an
    open in samples, combined across every view in the window. Replacing it with a direct report
    didn't show on the bench.
  - **The menu bar isn't built again on a switch.** `UsualBotCommands`' body ran once in a whole
    bench run. Making the focused menu values compare by what the menu shows changed nothing, so
    the closures in them stay.
  - **The sidebar is about 9 ms of a switch to a kept chat,** measured as main-thread busy time
    (about 85 ms in all). That's its layout with the window: with its selection held fixed, so
    rows don't follow the switch, the time didn't change.
- **`onHover` on a message hit-tests the text inside it on every pointer move.** Crossing a long
  chat kept the app busy for up to half a second at a time, and a scroll checked every message on
  every frame. The Mac's conversation has one tracking area, on its scroll view, and tells each
  message whether the pointer is over it from where SwiftUI laid it out (`onPointer`,
  `ConversationPointer`). Not during a scroll: the message the pointer was over keeps its bar
  until the scroll ends, where each message passing under the pointer would show its own.
- **Build `NSRegularExpression`s once.** Compiling the image-path pattern per paragraph was most of
  the Markdown parsing cost.

- **`ScrollPosition.scrollTo(id:anchor:)` left a search jump at the top on iOS 18.4** (Simulator),
  under the navigation bar, whatever the anchor. On iPhone `ConversationScroll` jumps with a
  `ScrollViewReader`, which centres, and the scroll policy stays on `ScrollPosition`. The Mac's
  scroll view centres the found message itself, once its marker is laid out (`JumpMarker`).
- **The two owners race when history and a jump arrive together** (a result found on the
  gateway). The taller content reaches `onScrollGeometryChange` before the jump, so the policy
  queues a move to the end, and on iOS 27 that move landed after the reader's `scrollTo` and won.
  The order of the `reload` and `jump` `onChange` handlers isn't fixed either. So the policy skips
  the end for the load a jump came with, and a jump scrolls again after the next layout.
- **A load changes the same counts news and sending do.** History for a search result adds items and
  your messages at once, so the jump-to-latest dot and "you sent, follow the end" compare counts only
  within one `transcriptLoad`. Rooms have no load count, so a page of older room history would read
  as sending.
- **macOS's soft scroll edge only fades; it doesn't blur.** iOS's soft edge (iMessage's header) is a
  progressive blur, but in active-window captures on macOS 27 the Mac's top edge left text under the
  name pale and sharp, with a deeper bar too and with the window toolbar's background shown. At the
  bottom `ComposerFloor` hides what scrolls under the message box instead. No public macOS
  API gives the iOS look, so the top of the Mac's sidebar has a glass strip behind it (a chat's header is solid, and the conversation stops at its hairline); an unmasked strip ends in a
  visible rim and shadow, hence its gradient mask. Judge edges with the window in front (`tell application id … to activate`,
  then `screencapture -l`): an inactive window draws them more plainly still.
- **Regular glass is a flat grey haze, with no blur, in a window you aren't at.** Tinted or not, in
  light and dark, and setting `appearsActive` in the environment doesn't change it. A full-width
  strip of it read as a grey band across the window's top, so `HeaderGlass` draws the colour under
  it there instead, under the same mask: text fades into the pane without blur. `.clear` glass
  stays clear in an inactive window, but its look in the window you're at wasn't compared.
- **Glass holds what it's set on.** Interactive glass cut the Needs You count where it overhung the
  circle and lit it brighter whenever the glass answered the pointer, so the count is drawn over
  the round button, out of its glass. Inside a `GlassEffectContainer` the container draws its glass
  over plain views beside it: the count there was cut where the circle overlaps it, and glass behind
  a label (`.background { Color.clear.glassEffect(…) }`, as the iPhone name capsule has) hid the
  capsule's words and the circle's glyph. A plain view anywhere in the footer outside the glass
  (over the container, beside it, or after it) drew a 1 pt line across the sidebar just above the
  glass while the pointer was in the footer; neither the scroll edge effect nor the glass answering
  the pointer did it. In glass of its own (`.glassEffect(.identity, …)`, which draws nothing) the
  count is whole, on top, and draws no line (macOS 27.3, December 2026, measured with the pointer).
  The drawn count takes no clicks; the round button's label carries its shape instead, undrawn.
  Identity glass inside the same container still joined the circle's press: for about four frames
  the count smeared up and to the right with the glyph. `SidebarFooter` now draws it over the
  container, still in identity glass, so a press leaves it crisp.
- **A tooltip's window stops at its control.** The panel keeps room around the label for its
  shadow, and that room reached 6 pt over the control. The panel takes no clicks, but a pointer in
  it showed the arrow, and the next control it went to kept the arrow (the footer's round button,
  whose hand covers its whole circle). `TooltipPlacement.window` cuts the room at the control.
- **A button takes clicks only inside its own frame, and only on its label's shape.** A frame,
  padding or `contentShape` set after the button moves it but doesn't widen what takes the click
  or shows the hand (`.clickable` sets the pointer on the same view): they go inside the label.
  `PressableAreaTests` clicks the footer's buttons and `IconButton` at their edges. What it can't
  see: the pointer's shape itself, and buttons it doesn't host.
- **A card on the iPhone message box's glass needs a fill relative to the box.** A system see-through
  fill (`.fill.tertiary` and kin) all but vanishes there in dark mode, and looks stronger in a
  screenshot than on screen. A solid grey doesn't work either: the box is #101010 in the window
  you're at, #393939 in an inactive one and #242322 in another capture, so one grey was lighter
  than some and darker than others. Cards there take `Theme.cardOnGlass` and its edge, plain white
  (black for the light edge) at a fixed opacity, so they're always a step lighter than the box.
  On the Mac the box is solid, so those cards are `Theme.surface` with a 1 pt `Theme.border`.
- **Hand-made blur behind the bars was tried and dropped (November 2026).** SwiftUI materials turn
  opaque grey in an inactive window; in `.withinWindow` mode `.contentBackground` and `.sheet` are a
  plain fill with no blur (read as a white shadow); Core Image `backgroundFilters` don't see SwiftUI
  content; Core Animation's private `variableBlur` on an effect view's backdrop drew a smeared blob.
  Use glass and the system's scroll edge effect.

## Inline widgets

- **WebKit doesn't paint in a covered window.** A widget in a Mac window behind others is blank in a
  background `screencapture` even though its page loaded and measured itself. Look at widgets on
  the iOS Simulator, or with the window uncovered. Setting WebKit's private
  `_windowOcclusionDetectionEnabled` crashes the app.

## macOS window and sidebar

- **macOS 26's sidebar width can't be set.** Its floating sidebar keeps a 140 pt floor and ignores `navigationSplitViewColumnWidth`, `NSSplitView.setPosition` and pinned item thickness. Don't drive sidebar widths through NavigationSplitView or its AppKit split view; ContactsSplitView lays the Mac sidebar out itself. Dragging the edge wasn't verified by automation.
- **Views under the toolbar strip don't show,** because the title bar container covers that strip. So the sidebar's toggle, Search and New are a `.navigation` toolbar group in the toolbar's own glass, after a clear `.navigation` item as wide as the list leaves (`toolbarGroupWidth`, measured from screenshots); only that clear item hides its shared glass. The toolbar also gives the window buttons their room.
- **A viewer hides the window's toolbar items once, and SwiftUI can put them back.** While a picture or table covers the window, `WindowToolbarCovers` sets `isHidden` on the items that exist then. A later SwiftUI update of the same toolbar can set `isHidden` back to false on an item that stayed, and rebuilding the `.navigation` group (taking it away and putting it back) replaces the group's items with new `NSToolbarItem`s that were never hidden: seen in a hosted window, December 2026, by logging identifiers and `isHidden`. The cover now watches `isHidden`, the toolbar's `items` and `NSToolbar.willAddItemNotification` until the last cover stops.
- **The chat's name and buttons can't be window toolbar items.** Tried on macOS 26: a `.principal` item centres on the window, not on the chat beside ContactsSplitView's sidebar (140 pt off with the full list), the scroll edge doesn't reach under it, and a glass button there gets the toolbar's glass as well as its own. They float in the chat's own `safeAreaBar` instead.
- **Trailing toolbar items land on the leading side.** `.primaryAction` is the leading edge on macOS. On macOS 26, put `ToolbarSpacer(.flexible)` before a plain `ToolbarItem`.

- **⌘-Tab away and back reaches every kept chat.** macOS turns the window inactive and active, which changes `appearsActive` for every view, and `RootView` sets the chat on screen to none and back (`LooksAtWindow`). A view that reads `appearsActive` runs its body each time: `MessageRow` did, for every loaded message of every kept chat (73 rows in the bench), so it's read only in `WhileActive`, made while the pointer is over a message or a sidebar row. Whether you're at the window isn't state `ContactsSplitView`'s body reads, and `AppModel.visibleContactID` changes only the chat on screen at once; Notification Center, the push plugin, `client.activity` and the read mark go after the frame (`afterFrame`, `FrameMark.afterCommit`), the presence report once for the chat and the window. Debug demo, long chats, eight kept, `USUALBOT_LOOK_BENCH` behind other windows on a loaded Mac (December 2026), median per flip: 178 ms leaving and 181 coming back before, 111 and 115 after, row bodies 73 to 0. What the remaining ~110 ms is hasn't been measured; still reading `appearsActive` are `MessageBox`, the sidebar's `HeaderGlass`, `DefaultAnswerButtonStyle` and the rail's hover card, and SwiftUI hands the changed environment to every kept chat's views. AppKit's own part of the switch isn't in the bench: the `app.active` and `app.resign` marks (`FrameMark`) time it on a real Mac.
- **The Mac's profile and room panels aren't `.inspector`s.** A Mac inspector is an AppKit split view: it slides on its own even-speed curve, which an app can't change, lays the chat out again on every frame, and in a long chat froze for about 100 ms mid-slide. `sidePanel` lays the chat out once at its new width, without an animation (`.animation(nil, value:)`), and then slides the chat, the panel and the name centred over the chat from one `SlideClock`: a `TimelineView` reads it on each frame, and each works out its offset from the same start and curve. Animated with the rest instead, the chat's width changed on every frame, and each frame laid the conversation out again, rewrapped it and scrolled it back to its end (about 30 layouts and 630 ms of main-thread time a toggle). With SwiftUI animations (a `GeometryEffect` for the chat, an environment-driven offset for the header's buttons), what was in the header's `safeAreaBar` started its animation a frame or more after the chat's and slid under the panel, and the panel's glass … and × didn't show mid-slide. On the clock, in slowed stills (December 2026), the … and × rode with the panel. The chat moves as far as its column's leading edge does (`SidePanelMotion.columnShift`): half the panel while the column (`Theme.columnWidth`) fits either way, nothing once the chat is narrower than the column, whose lines then wrap again at once and are covered or uncovered by the panel; the name, centred on the pane, moves half the panel's distance either way (`slidesWithPaneCentre`). The clock starts one run-loop turn after the toggle's update, so that update's work isn't counted as time already slid. With Reduce Motion, nothing slides: the chat and the panel go to their places at once. The sidebar is drawn over the chat (`zIndex`), because a closing chat starts a little past the list's edge, so its resize strip reaches only to the list's edge: drawn 4 pt past it, it took the chat's first 4 pt of clicks. It's 4 pt wide, inside the list; wider, it would cover the list's scroll knob, a few points in from that edge. The slide ends from its own start (`SlideClock.remaining`), not from the toggle: the start comes from a block queued after the turn, and a late one snapped the slide to its end. `USUALBOT_PANEL_BENCH`'s numbers don't tell a slide from none; `USUALBOT_PANEL_SLOW` and `screencapture -l` stills do.
- **What a panel's first frame no longer does** (all for its toggle to show within a few frames of the click). The chats kept out of sight keep the width they had (`PanelHold`, `HeldWidth`) and take the new one one at a time, 50 ms apart, starting half a second after the slide ends; a new toggle before then cancels it. Each costs a frame of 30-odd ms then, when nothing moves. A chat shown in that time is laid out at once. The profile and room panels stay built once opened (`keepsBuilt`), closed just past the window's edge, and their content doesn't change while closed (`WhileOpen`), so going from chat to chat doesn't build the profile again, and opening it in another chat updates it then. The profile's counts are read after the slide (`SidePanelMotion.duration`), each time it opens. Whether the profile is open lives in `ProfileSide`, and the open panel's width in `RoomForPanel`, not in `RootView`: there, each toggle ran the window's whole body twice. Debug demo, long Atlas chat with seven other chats kept, `USUALBOT_PANEL_BENCH` at 1800 pt on a quiet Mac (December 2026), first moving frame after the toggle (median): 217 ms opening and 150 closing before; 83 and 83 with the chat moved by a `GeometryEffect`; 133 and 116 with the `SlideClock`, which put the buttons back beside the panel. The clock costs less main-thread time a toggle (about 360 against 500 ms) but starts later. Most of that is the toggle's own update: the bench's `SlideTrace` marks put the end of it (when the slide's time starts) about 100 ms after the toggle opening and 85 ms closing, and what makes it longer than the `GeometryEffect` build's hasn't been found. Ruled out by measurement: the clock's observed flag set from `onChange` (a second update), and the profile's `.disabled` flipping at the click (enabling it a frame later, or never disabling it, changed nothing). The clock used to start at the hop after that update, so the next frame read no time slid and drew where the turn's had; it now starts one display interval back, and the first frame after the update has moved. With that, the first moved frame came at 133 ms opening and 100 closing (median). At 1030 pt the `GeometryEffect` build measured 133 and 117, from 250 and 183. The first opening after launch still builds the profile (about 200 ms). A Release build wasn't measured.

- **A closed kept panel is inert.** Kept built, a closed profile still ran: `RoutinesView` polled the gateway, its hidden Back button kept ⌘[ ahead of Go › Back, and a field in it could keep keyboard focus. Once the slide out ends (`sidePanelShown` false), the panel is `.disabled`, transparent, not clickable and hidden from VoiceOver; the profile goes back to its overview, which drops the page with its polling and its Back button; and a first responder inside the panel is let go at the close (`LetsGoOfFocus`; inside, not just over it: in a window too narrow for the chat to move, the message box reaches under the panel, and its caret stays), so nothing in it takes keys and the next keystroke goes to the message box (`typingFocuses`); the box isn't focused directly. The room panel drops its edit, settings and members state on a close and on a switch of rooms. The panel is disabled only after the slide out, not at the click, and enabled at the click that opens it, so its controls don't dim while you watch. None of this was tried with a real keyboard: the test checks the disabled state, the page reset and that the polling stops.
- **Every vertical scroll view on the Mac draws our own thin knob, not the system's scroller.** The sidebar takes `.scrollKnob` with the position it already drives, and the conversation draws the same knob in AppKit (`TranscriptKnob`), as a SwiftUI one asked what's under the pointer on every frame of a scroll; everything else (grouped forms through `SheetForm`, `ProfileForm`, the Settings pages and `ConnectView`, and the plain `ScrollView`s in menus, popovers and cards) takes `.thinScroller()`, which owns a `ScrollPosition` of its own. A new grouped form outside those wrappers needs `.thinScroller()` too, or it shows the wide scroller. With a mouse connected, macOS shows the wide, bright legacy scroller, and SwiftUI can't restyle it. `.scrollIndicators(.hidden)` still shows it then; `.never` hides it. The scroll view's frame already stops at the bars pinned over the chat, so its `containerSize` is the visible height and the knob's track is the whole frame: subtracting `contentInsets` as well shortened the track by both bars. Clicking the track to page and the system's scroll-bar setting aren't honoured. A grouped `Form` reports its scroll geometry (logged in the demo's Plugins sheet, November 2026), so the knob draws there; dragging it in a form and the knob's look in each place haven't been seen on screen. Horizontal scroll views and `TextEditor` keep the system's. The rail shows none. The message box's field isn't a scroll view; see Message box.
- **A Mac button that moves itself must act after the click.** The chat's name opens the side panel, which moved the name while it was centred over the chat. Toggled in the button's action, the name jumped to its new place while the rest of the chat slid: the release of the press lands in the same update and turns animation off for the button's label. Plain glass instead of interactive glass didn't help. `NamePill` toggles on the next run-loop turn instead. A press over accessibility never set the pressed state and slid either way, so only a real mouse click shows this. The chat now slides as a picture (`PanelSlide`) and the name, at the pane's leading edge, is held still against it (`staysAtPaneLeadingEdge`); the deferral is kept for that click, which hasn't been tried without it.
- **A SwiftUI fill in the top strip takes the title bar's double-click.** `TitleBarDoubleClick` acts only when the strip's hit view is a `TitleBarBackground`, and the hosting view answers for any SwiftUI fill over one. At 0.13.4 the header's `Theme.pane` covered `paneChrome`'s space view, so a double-click on the bar did nothing (probed at `v0.13.4`: the hit view was `NSHostingView`; without the fill, `TranscriptScrollView`). The bar's own `titleBarBackground()` sits between its fill and the name (`HeaderDoubleClickTests`). Anything new filled under the window's top edge needs the same.
- **A button in the window's top strip can drag the window.** The window server starts a drag in the window's drag region before the app hears of the click, and SwiftUI left the name's area in it: a press that moved a pixel or five dragged the window as well as opening the panel. `keepsWindowStill()` puts an AppKit view behind the name that can't move the window (`mouseDownCanMoveWindow`) and takes no clicks itself. Reasoned from AppKit's documented rule and tested only for the view's two answers; never tried with a real pointer. The rest of the header's bar is the title bar's, and still drags the window.
- **Keep the window wide enough for the open panel.** Opened in a narrow window, an inspector pushed the sidebar and the chat off both sides. `OpenPanelWidth` carries the open panel's width up to `RootView`, which counts it in the window's minimum width and folds the sidebar to the rail first. A profile kept 390 pt from when it had five tabs, which were that wide at the least (narrower, the form spilled over the chat at 320 or was cut off at both sides at 370). Its rows would fit narrower; that hasn't been tried.
- **The chat can need more than its 360 pt.** In the demo, Forge's approval card holds the chat at about 428 pt. Your bubbles do too below about 420 pt: each keeps 240 pt on its left (70 pt plus the 170 pt action bar slot in `MessageRow`), so with a profile or file panel open in a 900 pt window, a short message wraps and spills past the panel's edge (measured November 2026; the same with either panel). Such a row runs past the chat's trailing edge only: the conversation's stack (`WholePixelStack`) is as wide as it's offered. As wide as its widest row, it was centred wider than the chat, and every row lost its leading edge, a wide table's first column with it (seen with the profile open, December 2026). Not fixed. Don't make a side panel's starting width wider than the profile's.
- **A chat opens as the mouse button goes down on its row or tile, not as it comes up** (`OpensOnPress`). A click holds the button about a tenth of a second, which a `Button` waits out. So a row pressed and then dragged, or pressed and let go elsewhere, has opened its chat too. The button's own action still runs on release, for the keyboard and VoiceOver. So one click sets the selection twice, and picking the chat already open (`ChatPicking`) can't tell a second click from the release of the one that opened it: `ChatThread.openedAgain()` acts only on a chat marked unread, since opening it again would clear its NEW line. Leaving the chat (another taking its place, or its window closing) clears the unread line while it is hidden; looking away does not (`AppModel.showVisibleChat`, `ConversationSight`). Nor does leaving the main window's copy of a chat open in a window of its own: `left()` does nothing while the chat is still on screen. Not fixed: a kept chat scrolled so the line is just above the fold, with the message under it still in sight, comes back that line's height higher (33 px in the demo's Ops, December 2026). The line is the first view of its message's stack row (`row(of:)` on the whole `Group`), and the stack holds that row's top (`RowAnchor.resolve`), so the message moves up into the line's space. `NewLineLeavingScrollTests` scrolls the line's row wholly out of sight and misses it.
- **With no chat selected, the Mac sidebar sits about 200 pt in from the window's left edge,** leaving a blank strip. Seen right after sign-in and in the demo with an unknown `-selectedContact`; selecting a chat puts it back. Cause not looked into.
- **A Mac sheet's bar draws no `.navigation` item.** `SheetForm` put Back there: it was invisible, and its Esc with it, so a routine's run had no way out. Back now takes the bottom-left slot (`.destructiveAction`); a sheet using `extra` and `back` together would share it.
- **SwiftUI won't quit while a window shows a sheet,** and the app delegate's `applicationShouldTerminate` isn't asked. Closing the sheet's `NSWindow` doesn't help: SwiftUI puts it back while its state says it's open. `UsualBotCommands.quit()` closes the sheets, calls `terminate`, and exits half a second later if that was refused. Quitting from the Dock or at logout still goes through `terminate` alone and is unverified with a sheet open.

- **A SwiftUI drop destination holds the drag picture after the drop.** With `.draggable` and
  `.dropDestination` (or `onDrop`) the picture stayed frozen where the chat was dropped for about
  350 ms, though the drop was handled at once and the main thread was idle: timed in the demo,
  November 2026. Plain AppKit ends the drag 0–1 ms after `performDragOperation`. An AppKit drag
  source alone didn't help; the drop side has to be AppKit too. So the sidebar drags through
  `SidebarDrag.swift`: a source over each row and tile that watches the press rather than taking
  it, and one drop layer over the list that is found only while a drag is under way, and finds
  sections and pins from frames SwiftUI reports. Keep new sidebar drags on it.

- **A closure put in the environment can run from an older copy of the view that made it.** The
  sidebar's Hide Bot ran the `botEditing` that `ContactsSplitView` made before you opened that
  chat, and `selection` (`@AppStorage`) read there, through its binding too, was the chat open
  then: hiding a chat you had just opened left nothing open (December 2026, two runs of four). What
  such a closure reads must live in a reference every copy shares (`OpenChat`); writing
  `selection` from it works.
- **Not seen with a real pointer: the rail's hover card** (`RailHoverCard`, December 2026). The
  card was seen only forced on in the demo by a Debug-only launch argument, since dropped: its
  look, width, place and two-line cut in light and dark, over a reply, a room and a name alone.
  Its timing and what puts it away (`RailHover`) have unit tests, driven through the same call the
  rows make. Not seen: the 0.15 s wait, the switch between avatars under a moving pointer, and a
  click, scroll, key, context menu or drag putting it away. Crossing the 4 pt between two rows
  still leaves a frame or two with no card (it goes at once when the pointer leaves a row); the
  next shows without fading in again. A row counts only where the pointer is inside the list's
  frame less its safe area (the top strip and the footer) and outside the unread pill
  (`RailHoverRegion`), read from each row's `onContinuousHover`: whether SwiftUI's hover stops at a
  control floating over a row wasn't checked, so this doesn't rely on it. The rows' own hover
  tile (`hoverHighlight`) still lights under those, as before. It's an overlay on the window's
  content, not a child window, so it inherits the zoom and appearance, and only the row whose card
  shows reports where it is.
- **SwiftUI's `.help` tooltips in the window's content didn't always show** (December 2026,
  synthetic pointer: the chat header, Stop, the rail's avatars), while AppKit's own did; cause not
  found. The app uses `tip` instead (components.md), except in the window toolbar.

## Lists and text

- **A table in a quote loses the quote's bar.** Foundation's parser gives a quoted table's cells a
  table block of their own, so the table breaks out of the quote as a card (`ReplySegment.split`),
  and the quote's text carries on in the next bubble with its bar. A list keeps its numbers across
  the card. A table in a code fence stays code.
- **`.font(.system(size:))` ignores Dynamic Type,** and `Font.custom(_:size:relativeTo:)` doesn't help with the system font. Use `scaledFont`, and don't scale a size twice: `messageTextSize` and `composerButtonSize` arrive scaled. A `Spacer` in an `AnyLayout` that switches from a row to a column at accessibility sizes stretches the column; add it only in the row.
- **A scaled glyph overflows a fixed frame.** At the largest size a 13 pt symbol is about 44 pt, so a symbol in a fixed 28 pt circle keeps a fixed size, or the circle scales with it through a capped `@ScaledMetric`.
- **Replies keep their single line breaks, unlike CommonMark.** Agents write a line per item for platforms that show it, and Foundation's parser joins such lines with a space. `MarkdownBlock.keepingLineBreaks` gives each a hard break (two trailing spaces) before parsing, except in code. It spots indented code only as indented lines after a blank one, so an indented paragraph continuing a list item after a blank line keeps CommonMark's joined lines. Notification and sidebar previews stay one line on purpose. `parse` turns `\r\n` into `\n` first: Swift counts `\r\n` as one `Character`, so splitting on `\n` missed those lines.
- **Style inline runs explicitly when the view sets a font.** `Text` draws an `AttributedString`'s strong and emphasized intents only with no explicit font, so `MarkdownView.styled` sets one per run.
- **In a split reply, a proposed height means "fill this width".** `ReplyParts` tells a part it's being placed rather than measured by proposing a height (`FillsPlacedWidth.fills`), the only channel a layout has down to a bubble's background. A layout put between `ReplyParts` and a bubble or a card's table that drops or invents a height proposal breaks the shared width: the reply's parts go back to their own widths, or one fills where it should hug. `ReplyWidthTests` catches it.
- **Don't overlay transcript rows.** Replies run the full column width, so an overlay covers text; `MessageRow` puts the bar in a fixed slot beside your bubble and in the gap under a reply (`ReplyBarTests`). A new kind of row after a reply needs no room of its own: the reply leaves it.
- **Size reply images from their own pixels, and let them shrink.** A `maxWidth`/`maxHeight` frame around `scaledToFit` takes the whole width, so the border runs past the picture. A fixed size pushes the iPhone column off-screen. `ReplyImage` uses `.aspectRatio(size, contentMode: .fit)` with `.frame(maxWidth: size.width)`.

- **A Mac `Menu` ignores `.buttonStyle(.clickable)`, `.clickable(_:)` and `.inkProminent`.** They're `PrimitiveButtonStyle`s, which a `.menuStyle(.button)` menu doesn't take, so AppKit draws its grey box around the label. A system style works, but it flattens the label to a title and an image: the gateway button's status dot and spacer were lost under `.borderless`. An icon or text menu takes a system style; a menu with a drawn label keeps `.buttonStyle(.plain)` and `.clickable()`. So a menu gets its pointing hand from `.clickable()` on the menu itself, and a style set on a container that holds a menu (the narrow sidebar rail) stays a system one.
- **A Mac button styled `.borderless` or `.plain` doesn't colour by its role:** the room panel's Delete Room came out white beside Rename (December 2026). A row that deletes sets its own red (`RoomActionRow`); a menu item or a default-styled button gets it from `role: .destructive`.
- **Give an alert's text field its value before the alert opens.** Rename Room was shown straight from `edit` and its name set in `onChange(of: edit)`; from the room panel's button it opened with the name unselected and the caret after it, or empty. `RoomEditor` now sets the name and the room it renames together and shows the alert from the room, which comes with the alert to its Rename button, so the button no longer depends on `edit` still being set once the alert has begun to close. Unverified: that this was why ⌘A, typing and Return once closed it without renaming. Rename Bot (`BotEditor`) still works the old way and has shown its name selected from the Bot's `…` menu.
- **A text field inside plain glass loses its selection in dark mode on the Mac.** Glass draws what
  it holds vibrant, which turned Find's blue selection near white behind its white words after
  Return selected them (December 2026, seen on screen; light mode was fine). The tint wasn't it:
  `textInputTint()` alone left the white block. A view that holds a field takes `glassBehind(in:)`,
  glass as its background; Find, ⌘K and the ⌥Space panel do. On iPhone the message box's glass is tinted and
  its selection reads, so it keeps `glassEffect`. On the Mac the box is solid. Seen with the window key, the app in front.
- **A Mac window that isn't key draws prominent buttons unfilled,** in their label colour. Screenshots of a demo opened in the background (`open -g`) don't show which button is prominent.
- **Unverified: the routine pages in a Mac side panel.** `RoutineForm`'s panel chrome (title, bottom bar; no Esc or Return, as the message box beside it takes them), the Routines window, the week view and the Stop states were written without building or opening the app (December 2026); nothing about them has been seen on screen.
- **Unverified: Return and Esc in Mac sheets.** AX reports no default or cancel button for a SwiftUI sheet, so which toolbar button each key presses was checked only by reading `SheetForm`, not by pressing them.
- **A prominent button's label is white,** and dark mode's ink tint is near white, so `.borderedProminent` and `.glassProminent` buttons read white on white (seen on iPhone). Use `.inkProminent` / `.inkGlassProminent`: on iPhone they set the label to `Theme.primaryInk` (a `.foregroundStyle` on the button reaches the label), and on the Mac they fill dark mode with `Theme.prominent`, a grey white reads on. For the same reason switches take `.toggleStyle(.systemSwitch)`, the system's own on colour: under the ink tint the white knob vanished into a near-white track, and on and off looked alike.
- **Unverified: where the pointing hand starts over a Form row.** `pointerStyle` can't be probed from automation: events sent to a window move neither the cursor nor `onHover`. Pickers and switches in grouped Forms carry `.clickable()` on the whole control, which may take in its label.
- **`ImageRenderer` draws `SecureField` and `Toggle` as yellow blocks,** because it can't draw controls backed by AppKit. Sizes are right, but those controls need a run of the app to be seen.
- **On iPhone, a toolbar `Button` with an overlay never runs its action.** iOS 26 turns it into a
  plain bar button that draws the icon and highlights on a tap, but SwiftUI never calls the
  closure. The chat list's Routines button had `inboxBadge` (an overlay and an accessibility
  value) from 0.7.0 on, so it opened nothing; moving its `.sheet` or driving it through the
  environment didn't help. Badge a bar button with `.badge(_:)` and leave other modifiers off it.
  The one exception seen working is `.accessibilityLabel` (iOS 27.2 Simulator, December 2026):
  Routines still opened. The bar still gives the badge its own value ("1 item"), so the label
  says what the count means. Don't reach into UIKit for that value. A log line in the action is how to tell: UIKit logs "send control actions" either way.
- **On iPhone, don't use `.inspector`.** A compact inspector's content lives in the presenting chat's navigation stack: its toolbar items show in the chat's bar even while closed, `.toolbarVisibility(.hidden)` hides the chat's bar, and a `NavigationStack` inside it never pushes. Emptying its content to stop that leaves a blank sheet that can't be closed. Even a panel with no toolbar breaks the chat: with the room panel as an inspector, the room's `.principal` name pill never showed, so there was no way into the panel. On iOS the profile and the room panel are pushed instead, with `navigationDestination(isPresented:)`, which needs the split view's detail wrapped in its own `NavigationStack`: the detail column alone ignores it. The Mac doesn't use inspectors either (see the side panels above).
- **An iPhone `List` cell opens one context menu, the first in the cell.** With a menu on each
  pinned tile, touch and hold on any tile lifted the whole row with the first tile's menu.
  `PinnedTiles` puts one menu on the row, filled for the tile last touched and previewed as that
  tile alone. A `UIGestureRecognizer` that notes the touch and fails at once finds the tile: a
  SwiftUI `LongPressGesture` stopped a swipe that started on a tile from scrolling, a custom
  `ButtonStyle` made touch and hold open the chat instead of the menu, and hosting the tiles in
  their own `UIHostingController` showed no menu at all and hid them from accessibility.
- **An iPhone `List` section header can't use `.contextMenu`:** touch and hold triggers the header's button instead. `SectionHeader` uses `Menu(content:label:primaryAction:)`, so a tap folds and touch and hold opens the menu.
- **That `Menu` shows VoiceOver its parts:** a pop-up button, an unlabelled button and the label's image ("Go Down" for `chevron.down`). `accessibilityHidden` and `accessibilityElement(children: .ignore)` inside the label didn't change that (iOS 27 Simulator); `accessibilityRepresentation` on the menu, with its items as `accessibilityActions`, made one heading button. VoiceOver itself wasn't run, only the accessibility tree.
- **A `Form` gives a `Section`'s modifiers to each of its rows, header and footer.** A `.sheet` or `.confirmationDialog` on a section presents once per row: on iPhone, a Connect sheet on a section opened several times and closed Settings with it. Put a presentation on the form or on the one row it's about (Hermes Cloud's Start). A modifier on a `Group` of sections goes on every section the same way.

## Message actions

- **macOS 26 swaps the face symbols with the appearance.** `face.smiling` is an outline in light mode and filled in dark mode; `face.smiling.inverse` is the opposite. `MessageRow.reactSymbol` picks by `colorScheme` so React stays an outline. Seen in the app and in `ImageRenderer`; iPhone's long-press sheet doesn't use it.
- **A Mac menu's palette drops buttons without an image.** A `.palette` `ControlGroup` in a Mac context menu showed only the `+`, not the emoji, so the Mac menu draws each emoji into an `NSImage` for its reaction row, which shows all five and the More Reactions face (seen in the macOS 27 demo). iPhone has no context menu on a message: touch and hold opens `MessageMenuSheet`, as in Grok's app, because a context menu lifted a long reply over the whole screen and pushed its menu half off it. The sheet runs a picked action only once it has closed (`onDismiss`), since Select Text and Reply open a sheet or the keyboard, which can't start while it's still up. Scrolling past a message, Reply and Select Text from the sheet, and the + grid were checked in the iOS 27 Simulator; a reaction from it wasn't, because the demo has no session to react in.
- **SwiftUI's `onLongPressGesture` on an iPhone message ran its action only when the finger lifted**, so holding on showed nothing. `MessageLongPress` is a `UILongPressGestureRecognizer`, which begins at 0.3 s while the finger is still down, as Messages and Signal do. The shrink waits for a 0.15 s lead, so a tap or the start of a scroll shows nothing. Message text also doesn't take `.textSelection` on iPhone (`messageTextSelection()`), because its own touch and hold selected a word instead of opening the sheet; Select Text in the sheet is the way to select. Timing was checked in the iOS 27 Simulator by logging; not yet on a device.
- **Accessibility modifiers inside a `.contain` group reach each element in it** (checked on the Mac through AX). `MessageRow` puts its actions on the message's content, so every paragraph carries Reply, Copy and React. On the group itself they'd belong to the container, which VoiceOver on iPhone doesn't focus.
- **The Mac's swipe to reply shares the times swipe's trackpad path** (`TimeSwipe`, `SidewaysSwipe`).
  The first 4 pt lock the gesture: left still shows the times, right over a replyable message
  (`user`, `assistant`, `member`) moves that row, and a table or code block with room towards its
  leading edge keeps a rightward swipe. Notices, date lines, cards, tool output and routine lines
  don't move. Not yet felt on a real trackpad or Magic Mouse.
- **iPhone's sideways swipes are UIKit pans, not SwiftUI drags** (`MessageSwipes.swift`). A
  `DragGesture` inside the conversation either stops it scrolling or runs alongside it. `SidewaysPan`
  begins only when the finger moves sideways in its direction, and makes other pans (the scroll
  view's, iOS's swipe back from anywhere) wait for it; the screen-edge swipe back doesn't wait, so
  it still beats Reply. It stays out of a sideways scroller that can scroll (wide tables and code).
  Seen in the iOS 27 Simulator in a chat and a room; not tried on a device (haptics), on a wide
  table, on an audio message's scrubber, or with the keyboard up.
- **An `alignmentGuide` on an overlay's content was ignored** when placing the swipe's times past a
  row's edge: they sat inside the row, over your bubbles. `RevealedTime` uses a zero-width frame
  the text overflows instead.
- **SwiftUI doesn't ask a message's AppKit text view where its first line sits.** Aligned to
  `.firstTextBaseline`, the Mac's swiped-in times (`StripTime`) sat level with the text view's
  top, over 14 pt high, even with `firstBaselineOffsetFromTop` overridden. `MessageText` gives
  the guide itself, from the baseline `MessageTextView.sizeThatFits` measures (`FirstBaseline`);
  `TimeRevealTests` measures it within a point.
- **AppKit tracks a trackpad gesture from its first event and takes the rest from the queue**
  (`NSScrollingBehaviorConcurrentVBL`, seen with phased events made in a test, December 2026).
  `super.scrollWheel` given a gesture's `mayBegin` or `began` runs a loop on the main thread that
  takes the gesture's later events, its coasting included, straight from the event queue: a
  subclass's `scrollWheel` hears none of them. So `TimeSwipe` holds `mayBegin` with the rest until
  a swipe is decided, and hands a scroll on by putting the later events back at the front of the
  queue (they come back as copies, matched by time and content) before giving AppKit the first.
  Whether AppKit is still scrolling when fingers land (they stop a coast) is AppKit's live scroll
  (`willStartLiveScroll` to `didEndLiveScroll`), not a flag kept from momentum events, which it
  may take itself.
- **Posting an event outside a nested run of the main run loop ends a Swift Testing run.**
  `NSApp.postEvent` stops the run loop's current run; in a test that's the runner's own, which
  then exits with status 0 after the test, unreported, and runs nothing after it. The trackpad
  event tests post and dequeue inside a run of their own (`Chat.nested`). They're still off unless
  `USUALBOT_EVENT_TESTS=1`, and `scripts/check.sh events` (a CI step) runs each in its own process
  and checks that it ran.
- **What made events can't show.** AppKit ignores made coasting (nothing coasts, and a coast
  that starts without a gesture hangs its loop), so "fingers land on a coast" is given as AppKit's
  live-scroll notifications. Made events have no window, so `NSWindow.sendEvent` drops them: the
  tests hit-test themselves. A code block's or table card's scroll view keeps a vertical made
  gesture, with or without the swipe. Not yet felt on a real trackpad or Magic Mouse.
- **Unverified on iPhone:** the 44 pt hit areas from `touchTarget` (negative padding, so they spill past the control; a scroll view's edge may still clip them), the VoiceOver React action's reaction sheet, and whether VoiceOver reads a message group's author label on the way in.

## Message box

- **On Mac, Return can commit marked text and fire `onSubmit` in the same press.** By then the
  field editor has cleared its mark. Check the editor in the box's own window at key-down and
  leave that Return to the input method. Sending from `onSubmit` as well sends the draft early.
  Keypad Enter (`\u{3}`) also used to send through `onSubmit`. It needs its own handler because
  SwiftUI's `.return` misses it and keypad Enter must never answer an approval. Fn-Return arrives
  as Enter with Fn held (`MessageBox.enter`). The ⌥Space panel's field does the same, through
  `readsComposing`: its `onSubmit` sent on the confirming Return too.
- **iOS fires `onSubmit` for a Return `onKeyPress` handled.** `MessageBox` notes when Return picked from a menu (`pickedAt`) and ignores a submit within 0.3 s. On the Mac only a pick sets it: set on every Return, it swallowed a second message sent within 0.3 s.
- **Replacing `text` keeps the old selection.** Go through `MessageBox.replaceText(with:)` so the cursor lands at the end.
- **Moving a view between stacks resets it.** The field would lose focus and `+` would drop an open picker. `ComposerLayout` repositions the same subviews; keep views that hold focus or presentation state in one place in the hierarchy.
- **The bottom safe area doesn't separate the keyboard from the home indicator.** In the iOS 26.5 Simulator, readers ignoring `.container` and `.keyboard` both report 34 pt with the keyboard down and 335 pt up. `ChatBars` reads the window's own bottom inset (UIKit), which leaves the keyboard out, and takes the rest as the keyboard. Unverified: a phone without a home indicator, and the eased margin during a swipe-down. The device tool's drags can't reach into the keyboard, so a swipe can't be scripted in the Simulator.
- **The iPhone dictation bar's words are drawn over the field, and its row changes by construction** (`DictationBar.FieldWords`, `DictationBar.Slot`). The field stays through a take, untouchable and with no caret; while words arrive a `Text` in the field's place draws ink with the newest chunk grey. A second SwiftUI `Text` once kept a last word off a line alone and the field didn't, so Stop can still step if wrapping differs. Unfocused, a vertical field with a line limit shows its first lines, not the newest, so while the bar draws the field has no limit and is clipped to three lines from its bottom (`FieldWords` measures three `Text` lines plus what the field adds). Each control slot of the row carries `.transaction(value: row) { $0.animation = nil }` with identity transitions, keyed on a take's own state (`DictationBar.Row`: outside a take, typing and a reply starting animate as before). A removal transition keeps its view in `ComposerLayout`'s subviews, so a fade drew two rows. That transaction also stopped the slot's own move, so as the box's height animated the row rode its top edge: `.geometryGroup()` outside it lets the slot move with the box while its look changes at once. A take's start comes with animations off (`MessageBox.listen(in:)`), the box growing 46 → 84 pt in one frame, as ✕ ends it, and only the caption fading in (`DictationHint.fadesIn`). Animated, the box grows upward while SwiftUI animates a view's place from its parent's top: the bars and caption, new, and the row, changed at once, were placed under the old top and drawn below the box until it caught up (#332, round 2, iOS 27 Simulator). Moving the animation into the box (`.animation(_:value: expanded)`) left the chat above outside it: the conversation jumped 38 pt while the box grew. With no animation but not disabled, the mic's tap let Core Animation cross-fade Stop in and slide it from the mic's place. Not solved: the messages above land 2–3 frames after the box, as the scroll view's correction for a taller inset comes from `onScrollGeometryChange` (a shorter one, ✕, UIKit clamps in the frame). "Preparing…" keeps the listening hint's height, so the words can change with none. Inside a geometry group a slot that changes width slides sideways, so Stop is drawn `stopShift` left of the mic's place (`.offset`) rather than given 6 pt more room, and the bars' frame gives that back on its right. A take that starts or ends as the keys move does so a turn later, out of UIKit's keyboard block, where Core Animation cross-faded glyphs and fills. After Stop the bar stays on "Transcribing…" until the words land: putting the waveform and Stop back for that wait read as the wrong state. Once the words are in, the typing box takes its height with the keys still down, and only then is the keyboard asked for: asking while the bar still drew grew a wrapping draft mid-rise and cut its first line under the usage banner. The bar's mic drops a press's dim at once: fading out, it carried over to Stop. Send's arrow and spinner are two buttons by `.id`: the glass style's label cross-faded them. Measured ends, round 4 of #281 (iOS 27 Simulator): Stop with the keys up and the keys going down animate with the keyboard; ✕ and Try Again's words animate their height. Send's and ✕'s ends and Try Again's start change in one frame (`Dictation.endsAtOnce`, `disablesAnimations`): the screen held its frame for 25 to 80 ms as they did their work, which broke the 0.25 s animation into steps, and Try Again's row, animated, stood where the idle one had and slid down as the failure went. `+` is a `Menu`, which plays its own appearing when put back, so on iPhone it stays through a take at zero opacity under ✕. Not solved: Send's glass press glow brightens over 3 frames before its spinner comes in one; the bars sit 14.3 pt from ✕ and from Stop, not 12, as they're whole 5.5 pt steps.
- **The iPhone message box opens on the keyboard, not on focus.** Opening on focus grew the box before the keys rose, a beat apart on a phone. `keyboardUp` from `ChatBars` changes in the keyboard's own animation, so the box opens and closes in it. Unverified: the 0.6 s fallback for a hardware keyboard, which raises no keys. The headless Simulator always raises them.
- **An iPhone vertical `TextField` keeps its height after its width changes.** Widened from the one row to the box's whole width, a draft that took six lines there kept their height with four lines of text, until a tap moved the cursor and it shrank by about 43 pt (iOS 27 Simulator, December 2026). So a chat's draft that wraps beside the buttons keeps the two-row layout with the keys down too (`ComposerLayout.expandsAbove`), and the field's width doesn't change with the keyboard.
- **iPhone: "Sign In with Browser" stays under the keyboard on the Connect screen.** iOS scrolls only the focused field into sight. The grouped `Form` can scroll far enough (with the keys up its range is 0–142.5 pt on an iPhone 16 Pro, 0–240.5 pt on an SE), but three ways of asking it to left it at 0 on the 16 Pro and at iOS's own 72.5 pt on the SE (iOS 27 Simulator, December 2026): `ScrollPosition.scrollTo(y:)` from the keyboard's `didShow` notification, the same a main-loop turn later, and `ScrollViewReader.scrollTo` on the field's row. Apple's forums say `.scrollPosition` doesn't work with a `List`. Likely fix: the button pinned above the keys.
- **On iPhone, following the end, the conversation glides with the keyboard and to what arrives** (`ConversationScrollState.Motion`). The keyboard's room reaches the conversation in one layout, and the follow-the-end correction scrolled there at once: it jumped 367 pt a frame before the keys showed (iPhone 16 Pro, December 2026). Two traps, both seen in the iOS 27 Simulator's log. The glide puts the scroll view in `.animating` and `.idle`, and the scroll view reports no position mid-glide, so the phase handler's correction (`scrollingByHand(false)`) was the glide's own target asked for again without animation, and the whole glide was drawn in one frame; a phase change during a glide now asks for nothing. The glide ends when the scroll view goes from `.animating` back to `.idle`: `withAnimation`'s completion for a `ScrollPosition` scroll came 2–19 ms after `.animating`, with the conversation still where it began, and ending the glide there let the next report jump it. A glide the scroll view hasn't started after 450 ms is dropped, not landed: one asked for as the keyboard came up, before the scroll view had the keyboard's inset, was never drawn, and landing it then moved a short chat 22 pt half a second after the keys settled, where main left it. Sooner than that, a glide whose completion comes while the scroll view isn't `.animating` wasn't drawn, and the next position reported is corrected as after a jump: in a room two glides asked before the keys moved left the chat 18 pt short of its end, the scroll view having taken the first, and with the second held as under way nothing asked again. A short chat reports no position after, so it stays where main leaves it. And a glide asked for while a chat opened at its NEW line took its room ended at the top of the content, so away from the end a resize lands at once, as before and as on the Mac. The frames a glide reports aren't corrected (`gliding`). Your own message, reloads, jumps and earlier messages coming in above land at once. On iPhone, messages arrive whole, with no fade: a long reply faded in after the jump to its end left the screen blank. A glide also ends when a report moves away from its target while the scroll view isn't animating: a reopened chat's scroll view went 330 pt the other way under a glide it never drew. From your own Send until something arrives, moves land at once, as before. Send empties the box, sends and puts the keyboard away in one update, so the chat makes room for your message and the keys at once. Emptying the box first and sending a frame or two later didn't bring your message sooner: the update that builds it and lowers the keys took 150–250 ms of the main thread either way (Debug, iOS 27 Simulator), so the text was on screen nowhere for about 380 ms instead of 110; with the keyboard sent ahead of the message, a room went 285 pt down and 52 pt back up, and the box hung over a black band where the keys had been. Measured in the iOS 27 Simulator: a reply now glides (19 frames, largest step 19 pt). The keyboard at the end does not: its first 267 pt are drawn in one frame, outside the keyboard's animation, about 100 ms after its inset reaches the scroll view, and no move we ask for names that position. The requests made inside the keyboard's animation, while the bottom inset was still the old one, didn't move it; away from the end the same kind of request moved at once and UIKit carried it with the keys. Unsettled.
- **An iPhone chat at rest redraws about 14 identical frames a second, in bursts every 1.000 s; the source is unknown** (iPhone 16 Pro on a real gateway, after a finished reply, Simple view, December 2026). Nothing in the app ticks every second in that state: the helpers' clock (`HelperRows`) does, but only while a helper runs, and now stands still out of sight. To try on the device: gateway events written to the chat's observed state whether or not they changed anything (`ChatThread` `session.info`, and whatever falls through to `state.apply`), which would redraw the chat on every event the gateway sends; the Live Activity's `Text(…, style: .timer)` and `symbolEffect` (`ReplyLiveActivity`), drawn by the system while an activity is left; an inline widget's page with a timer; `WorkingPulse` (1.6 s, while a Bot or a process is working). Instruments' Core Animation commits by process tells the app's frames from the system's.
- **A Mac `TextField` ignores line spacing.** `.lineSpacing` and `.lineHeight` (macOS 26) both left a vertical field's 15 pt lines about 17.5 pt apart, and setting a paragraph style on the field editor made the text taller than the field, which scrolled instead of growing (December 2026). So the Reply popover types in `GrowingTextEditor`, a `TextEditor`, which takes `.lineSpacing`. A `TextEditor` doesn't grow, so the view finds its `NSTextView` behind it and sizes itself from TextKit 2's `usageBoundsForTextContainer`: `n` lines measure `n` line heights plus the spacing between them, not after the last, and a trailing empty line counts. Its own scroller is hidden (`hasVerticalScroller` off, as `.scrollIndicators(.never)` alone may not hold under a mouse) and the app's `ScrollKnob` drawn from the text view's clip view instead, at the conversation's resting opacity, in a 7 pt gutter the text gives up only while it scrolls, reaching 6 pt past the editor into the space beside it. It also took Tab as a tab and Escape for completions, and turns on smart quotes and dashes, which the field had off; `ReplyField` handles those keys and the view turns the substitutions off. The message box is still a `TextField`. Unverified, as automation can't type into a background window: undo, the spell-check underline and input-method composition in it, and the caret's line staying in sight while typing past ten lines (an AX caret move at either end was seen to scroll there).
- **A Mac popover doesn't take its window's zoom.** Its content gets `dynamicTypeSize` at actual size, so the Reply popover stayed 14 pt with the window one step up. `keepsWindowZoom()` on its content applies `windowZoom`, which does reach it.
- **The Mac draws Send grey in a window you aren't at.** macOS greys tinted glass while its window
  isn't key: `.glassProminent`, and `.glassEffect(.regular.tint(_:))` too; `appearsActive` and
  `controlActiveState` set to active didn't change it. Automation launches the demo in the
  background, so screenshots show it grey. Unverified: the Bot's colour in a key window.
- **The Mac's message field has no scroll view.** Past its eight lines the text scrolls in the window's field editor, inside a private clip view AppKit lays over the field, and SwiftUI reports none of it. `fieldScrollKnob` finds the clip view through the window's first responder and draws `ScrollKnob` from its bounds, at a stronger resting opacity than the conversation's, since it's the only sign of text out of sight. A window has one editor for all its fields, so it counts as this field's only while it sits over it. Out of focus the field shows its first lines and can't scroll, so the knob goes. The field keeps 8 pt clear at its trailing edge for the knob once it has wrapped. `QuestionCard` and `NewBotSheet`'s fields (up to four lines) don't take it: their bezels leave the knob no margin. Seen in a background demo window: the knob following the caret, in light and dark. Unverified: dragging it, which automation can't do in a background window. The iPhone is unchanged, and whether its field shows the system's indicator while you scroll wasn't looked at.
- **A button in the Mac chat's bottom bar greys the bar.** A button in the system's default style in the `safeAreaBar` holding the message box, even a hidden one at zero opacity, makes macOS draw a grey backing across the whole bar. So ⌘. for Stop is View ▸ Stop Reply in the menu bar on the Mac (`StopReplyCommand`); the iPhone keeps its hidden button. Unverified: pressing ⌘. itself, which automation couldn't do without taking the keyboard.
- **The Mac's text field eats ⌘V.** Its field editor takes `paste:` before SwiftUI's `onPasteCommand` sees it, and pastes a copied file as its name, so `onPasteCommand` on the message box never ran. `pastesAttachments` watches the key with a local event monitor and takes ⌘V only when the clipboard holds files, or an image without text; anything else goes on to the field. Edit ▸ Paste in the menu bar still only pastes text. Checked in a background demo window with ⌘V sent to the app; the clipboard path under a key window wasn't run by automation.
- **A hosted Mac `TextField` can take Esc before `onExitCommand`.** With Search hosted and Esc sent to the window, `.onExitCommand(perform: close)` did not run `close`; `.onKeyPress(.escape)` did. Find and the Reply popover already use `onKeyPress`; Search does too, and leaves Esc to the input method while text is being composed. In the live demo on one Mac, Esc closed Search even with `onExitCommand`.
- **iPhone paste needs iOS 27, and is unverified.** `onPasteCommand` is Mac-only even in the iOS 27 SDK, so the iPhone uses `pasteDestination` (iOS 27), on the box around the field rather than the field, so the field pastes text first and only what it can't reaches the box. Xcode 26's SDK marks `pasteDestination` unavailable on iOS outright, so it sits behind `#if compiler(>=6.4)`: a build from Xcode 26 has no iPhone paste at all, while CI and TestFlight build with the Xcode 27 in `.xcode-version`, so shipped builds include it. Not run: the only iOS 27 Simulator was held by another session. If Paste doesn't appear in the field's menu with a photo copied, the next step is a Paste item in the + menu.
- **Unverified: the iPhone sign-in sheet closes itself.** `SignInPage` cancels the task running `WebAuthenticationSession.authenticate` once Hermes says the app connected, relying on task cancellation to dismiss the sheet. Not yet run on a device or Simulator; if the sheet stays, keep an `ASWebAuthenticationSession` and call `cancel()` instead.
- **Return on an empty box answers an approval (Mac).** While a card waits, Return and 1 (Allow once) and 2 (Don't allow) in the empty box answer the oldest card (`ApprovalKeys`), even scrolled out of sight; the card's buttons show the keys. With text, files, quotes, an edit, the `/` menu, dictation or input-method marked text they go to the box as before. A 1 or 2 typed into the focused empty box to start a message answers the card instead. Keys `typingFocuses` moved into the box, and any within 0.5 s of that, are left as text (`TypingFocus.justRedirected`): the check assumes the replayed key reaches `onKeyPress` within that time. Unverified: both guards, and that `hasMarkedText` on the window's field editor is the box's.
- **“Allowed in this chat” can outlive the grant.** It's kept in memory until the app quits or the chat opens on another stored session, and not cleared on reconnect: the dashboard gives each attach a new live session ID, while Hermes keys the grant by the durable session. A gateway restart drops Hermes's grants and leaves the list up (✕ only hides the line). Whether Hermes keeps grants across a compression that moves the chat to a new stored session isn't verified; the app empties the list then.
- **The demo's Connect card and Apps page don't share state.** Connecting Notion in Scribe's chat leaves it unconnected on the Apps page; each fakes its own result.
- **Demo mode can't show a thinking level change.** `ChatThread.setReasoning` needs a live session, so the Thinking slider snaps back there.

## Audio and video

- **One `AVPlayer` for the app (`MediaPlayback.shared`).** Views compare its key, so reading
  `elapsed` outside the playing view would redraw every player ten times a second. A finished file
  stays loaded at its start, so a full-screen video isn't pulled out from under AVKit.
- **Read Aloud hangs off the player.** `ReadAloud` sets `MediaPlayback`'s `willPlay` and `left`,
  so a file starting, a chat being left and the panel closing stop the reading with no call at
  those sites. A new way to make sound has to go through `MediaPlayback.play` or stop the reading
  itself, as `CallBar` does. It shares `SpokenReply`'s cleaning with on-device calls, so a change
  to what's spoken changes both. Unverified: that sound comes out (the state and timing were
  checked on the Mac and the iPhone simulator, not heard), a real iPhone's silent switch and other apps' music resuming
  afterwards, and VoiceOver speaking over a reading.
- **AVPlayerView exposed nothing to the accessibility tree** inline in a chat (macOS 27, checked
  with AX queries, not VoiceOver itself), so on the Mac the playing video is one element with
  Play, Pause and Play from the start. Its full-screen button shows on hover only; unverified with
  VoiceOver.
- **The panel is hidden, not removed,** so its views never disappear: `QuickPanel.close()` stops
  what played there through `QuickMessageView.panelClosed()`.
- **Unverified:** Ogg/Opus and WebM in AVFoundation (they show "can't play" and Share if not), iPhone
  inline playback and full screen, and the silent switch with the `.playback` session.

## Voice and permissions

- **Permission callbacks crash under Swift 6.** A framework closure written in a `@MainActor` type is inferred main-actor isolated and traps on a background queue. Mark such callbacks `@Sendable` or form them in a nonisolated context.
- **macOS aborts an app that requests speech recognition without `NSSpeechRecognitionUsageDescription`.** Xcode doesn't generate that key for macOS, so both dictation strings live in `Config/Info.plist`. Check the built plist with `plutil -p`.
- **Keep one Mac build of a bundle ID when testing privacy prompts.** Older builds in other DerivedData folders stay registered with LaunchServices. Delete them, `lsregister -u` each, `lsregister -f` the current build, and open it with `open`.
- **The iOS Simulator has no speech model,** so dictation fails there. Test recognition on a device or the Mac.
- **Dictation asks for a Bluetooth headset's microphone** (`.record` with `.allowBluetoothHFP`, as calls already do) **and starts the engine again if it stops**, as a call does. Unverified on hardware: that the headset's microphone is used, HFP quality, whether music ducks or pauses, taking AirPods out mid-dictation, and a phone call arriving during dictation. Issue #174 stays open until someone has tried those.
- **On-device speech recognition can fail as it starts** (`kLSRErrorDomain` 300, "Failed to initialize recognizer") even though `supportsOnDeviceRecognition` is true: always in the Simulator, which has no speech model, and on a device without the language's model. A call used to listen again at once, thousands of times a second, behind a silent bar. `VoiceCall.afterRecognition` now moves to Apple's servers once, then ends the call with the error. Unverified: which error a real iPhone gave, and whether the server path then works there.
- **Echo cancellation can fail to start on the Mac** (`AUVoiceProcessor` -10875, dependent on audio devices). `CallAudio.start()` retries without voice processing and the call takes turns. The `call` log category says which mode a call got. On 13 November 2026 a USB microphone with two input channels as the default input made both attempts fail (Core Audio logged `AggregateDevice` channel-count mismatches), so the call ended with "The microphone couldn't start"; the same build had started a call on that Mac earlier that day. Unverified: what changed in between.
- **WebRTC runs through WebKit, by design,** because Apple ships no public WebRTC API. The web view must be in the hierarchy (`LiveCallHost`), the page needs a secure origin for `getUserMedia` (an `https://…invalid/` base URL, nothing fetched), autoplay needs `mediaTypesRequiringUserActionForPlayback = []` plus inline playback on iPhone, and the microphone needs TCC plus the `WKUIDelegate` grant.
- **GPT-Live's `start()` must stop if the call ended during the microphone prompt.** `CallSession.hangUp` ends the engine, but `LiveCall.start` used to go on after `requestRecordPermission` and load the page, and `pageLoaded` called `start()` with no check. A second `end` was a no-op once the phase was already ended, so the microphone could come on with no call on screen. After the prompt, `start` returns if the phase is no longer starting; `pageLoaded` closes rather than starting when the call has ended; `end` always tells the page to close.
- **macOS refuses notifications from ad-hoc signed builds.** `requestAuthorization` fails at once for a `CODE_SIGNING_ALLOWED=NO` build. To test them, copy the app out of DerivedData and `codesign --force --deep --sign "Apple Development: …"` it, with no entitlements so it keeps the same defaults and sign-in. That copy reads the Keychain as a new app, so macOS may ask.
- **A launch argument pins its default.** `-selectedContact forge` overrides `@AppStorage` for the whole run, so selecting another chat appears to do nothing. Leave it out to test anything that changes the selection.
- **`usualbot://` links need `handlesExternalEvents` on the view as well as the scene.** With only the scene's, every link opens another window. With several builds registered, `open` may launch any of them: name the app.
- **Mac placeholders: Find and ⌘K colour the AppKit field's own placeholder `Theme.macPlaceholderInk`; the message box stays the system's grey** (3.95:1 light). SwiftUI ignores a prompt's colour there, and a placeholder we draw stayed under a half-typed accent because a `TextField` can't report that an input method is composing. The AppKit placeholder is hidden while marked text is showing, so Find and ⌘K can take a readable colour without drawing over composing. iPhone Find draws its own (`drawnPlaceholder`); iPhone puts marked text in the binding, so it goes as composing starts.
- **A Mac `TextField` sets its binding when it takes focus,** with the value it already has. A custom binding that marks a field as edited on set (the template form's `touched`) must compare first, or a sheet's first field looks edited as soon as it opens.
- **A menu can't hold the profile's model choices.** On macOS 27 (November 2026) an inline `Picker` inside a titled `Section` of a `Menu` drew only the section's title, with no models under it, so nothing could be picked; the same picker in a submenu worked. The model is a glass button opening a popover of plain rows (`ModelButton`) instead. That popover inherits the profile form's style: a `TextField` in it needs `.labelsHidden()`, or its placeholder lands at the trailing end. On iPhone it's a sheet and fills it.
- **The Mac profile's pages open in place, not through a `NavigationStack`.** The panel isn't a window column, so the page is `@State` with our own glass back button (Esc and ⌘[ too), and switching Bots goes back to the overview. Next Up's rows open Routines on the Mac; on iPhone they only switch, because a list row that pushes and holds a switch takes taps meant for the switch.
- **Reading the accessibility tree can crash the Mac app after a chat switch.** In the demo: send a message, open another chat, come back, then read every element's attributes or actions through AX. The app dies of a stack overflow inside SwiftUI (`AccessibilityNode.accessibilityLabel` calling itself through `applyProperties`), not every time. Seen on macOS 27 in November 2026, on `main` before drafts were added. Unverified: the cause, and whether VoiceOver itself runs into it.

## Diagnostics

- **On iPhone every launch is in the background at `didFinishLaunching`.** With scenes, the scene
  connects and comes to the front after it, so `applicationState == .background` there doesn't
  mean a launch into the background: the first version took every launch for one and cleared the
  launch guard's marker before the first frame. `DiagnosticsUI` asks one turn later, with no scene
  in front (seen on the iOS 27.2 Simulator, December 2026).
- **A UI test runner's queries show as stalls.** With WebDriverAgent driving the Simulator, each
  request (a tap, a find, the tree) was followed within 30 ms by two to four 110–160 ms
  `perf.stall`s, and the main thread was busy 10–15 s a minute; idle with no runner, none in two
  minutes and 8–26 ms busy. Swipes alone made none. Compare stalls only across runs driven the
  same way.

## Tests

- **The hosted-window suites run one after another, whatever the process does in parallel.** Every UI test is `@MainActor`, so a test's own time in the log is mostly waiting for the main thread, and the suites that host windows take most of UsualUI's run. A new hosted test adds its full main-thread time to every run: share a window or fixture and say what it costs. `AppModel.demo()` costs about 0.3 s of the main thread each time it's built.
- **`aZoomInAFarJumpsWindowReachesItsRowsAndTheLotsBelow` once found a row one line taller in the window laid out fresh at the zoom than in the scrolled one, and it isn't explained.** It hasn't been reproduced locally, under main-thread or CPU load. The comparisons wait for each window's layout to stop changing (`settled()`), not for a fixed time.
- **A wait's limit is its test's `.timeLimit`, not the suite's.** A regression that stalls every wait would cost a serialized suite one limit per test, past the CI job's 45 minutes; `poll` fails a file's later waits at once after one has hung.
- **On iPhone a room's take draws its bars without `DictationBar.stopShift`'s room** (`MessageBox.fill(shifted:)`): a room has no `+`, so its row takes the other branch, and its bars end 6 pt nearer Stop than a chat's. Kept as `main` drew it when the Mac's one-line take shared the code (December 2026); worth making the same once someone looks at a room's bar on a phone.
