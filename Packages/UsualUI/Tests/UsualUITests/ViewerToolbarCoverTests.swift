#if os(macOS)
    import AppKit
    import Testing

    @testable import UsualUI

    /// Covers on a hosted window's toolbar: items stay hidden while a cover is up, even
    /// if they are shown again or a new item is inserted, and come back as they would
    /// with no viewer. One window, two or three items; waits on `isHidden`.
    ///
    /// Six minutes, as for the other suites that wait on the main actor (`poll`): a test's time
    /// counts from when its suite started, behind every other test on the main thread. On CI the
    /// first test, whose body takes milliseconds, waited 121–140 s for its turn.
    @MainActor @Suite(.serialized, .timeLimit(.minutes(6))) struct ViewerToolbarCoverTests {
        private final class ToolbarItems: NSObject, NSToolbarDelegate {
            let identifiers: [NSToolbarItem.Identifier]
            let allowed: [NSToolbarItem.Identifier]

            init(_ names: [String], allowed: [String]? = nil) {
                identifiers = names.map { NSToolbarItem.Identifier($0) }
                self.allowed = (allowed ?? names).map { NSToolbarItem.Identifier($0) }
            }

            func toolbarAllowedItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
                allowed
            }

            func toolbarDefaultItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
                identifiers
            }

            func toolbar(
                _ toolbar: NSToolbar, itemForItemIdentifier itemIdentifier: NSToolbarItem.Identifier,
                willBeInsertedIntoToolbar flag: Bool
            ) -> NSToolbarItem? {
                let item = NSToolbarItem(itemIdentifier: itemIdentifier)
                item.label = itemIdentifier.rawValue
                item.view = NSButton(title: item.label, target: nil, action: nil)
                return item
            }
        }

        private func window(items: ToolbarItems) -> NSWindow {
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 600, height: 400),
                styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = NSView(frame: NSRect(x: 0, y: 0, width: 600, height: 400))
            // A shared identifier restores the last window's items, including one a
            // previous test inserted.
            let toolbar = NSToolbar(identifier: NSToolbar.Identifier("viewer-toolbar-covers-\(UUID().uuidString)"))
            toolbar.delegate = items
            toolbar.displayMode = .iconOnly
            window.toolbar = toolbar
            return window
        }

        private func cover(on window: NSWindow) -> ToolbarCover {
            let cover = ToolbarCover()
            window.contentView?.addSubview(cover)
            return cover
        }

        @Test func aCoverStoppingLeavesTheLaterCoverHidingTheItems() throws {
            let items = ToolbarItems(["search", "new"])
            let window = window(items: items)
            let toolbarItems = try #require(window.toolbar?.items)
            try #require(toolbarItems.count == 2)
            #expect(toolbarItems.allSatisfy { !$0.isHidden })

            let first = cover(on: window)
            #expect(toolbarItems.allSatisfy { $0.isHidden })
            let second = cover(on: window)
            first.stop()
            #expect(toolbarItems.allSatisfy { $0.isHidden })
            second.stop()
            #expect(toolbarItems.allSatisfy { !$0.isHidden })
            window.close()
        }

        @Test func anItemHiddenBeforeAnyCoverStaysHiddenAfterTheCoversStop() throws {
            let items = ToolbarItems(["search", "new"])
            let window = window(items: items)
            let toolbarItems = try #require(window.toolbar?.items)
            try #require(toolbarItems.count == 2)
            let alreadyHidden = toolbarItems[0]
            let shown = toolbarItems[1]
            alreadyHidden.isHidden = true

            let first = cover(on: window)
            let second = cover(on: window)
            first.stop()
            second.stop()
            #expect(alreadyHidden.isHidden)
            #expect(!shown.isHidden)
            window.close()
        }

        /// The window is gone before `stop()`: the record must not stay under that key.
        /// `dropHome` is the weak reference going nil; the window itself is kept so the
        /// test does not wait for AppKit to release it.
        @Test func aCoverWhoseWindowIsReleasedBeforeStopLeavesNoRecord() {
            let items = ToolbarItems(["search", "new"])
            let window = window(items: items)
            let cover = cover(on: window)
            #expect(WindowToolbarCovers.hasRecord(for: window))
            cover.dropHome()
            cover.stop()
            #expect(WindowToolbarCovers.hasRecord(for: window) == false)
            window.close()
        }

        /// A leftover record must not make a later window's first cover hide nothing.
        /// The stale key is planted on this window: address reuse is not relied on.
        @Test func aNewWindowHidesItsItemsOnItsFirstCoverAfterAStaleRecord() throws {
            let items = ToolbarItems(["search", "new"])
            let window = window(items: items)
            let toolbarItems = try #require(window.toolbar?.items)
            try #require(toolbarItems.count == 2)
            WindowToolbarCovers.plantStaleRecord(for: window)
            let cover = cover(on: window)
            #expect(toolbarItems.allSatisfy { $0.isHidden })
            cover.stop()
            #expect(toolbarItems.allSatisfy { $0.isHidden == false })
            window.close()
        }

        /// While a cover is up, a later update that shows an item again must hide it
        /// before the next frame. One window, two items; waits on `isHidden`.
        @Test func anItemShownAgainWhileCoveredIsHiddenAgain() async throws {
            let items = ToolbarItems(["search", "new"])
            let window = window(items: items)
            defer { window.close() }
            let toolbarItems = try #require(window.toolbar?.items)
            try #require(toolbarItems.count == 2)
            let search = toolbarItems[0]
            let cover = cover(on: window)
            defer { cover.stop() }
            #expect(search.isHidden)

            search.isHidden = false
            try await poll("the shown item to hide again") { search.isHidden }
        }

        /// A toolbar item added while a cover is up must hide too, including one
        /// inserted after the cover started. One window, two then three items.
        @Test func anItemInsertedWhileCoveredIsHidden() async throws {
            let items = ToolbarItems(["search", "new"], allowed: ["search", "new", "extra"])
            let window = window(items: items)
            defer { window.close() }
            let toolbar = try #require(window.toolbar)
            try #require(toolbar.items.count == 2)
            let cover = cover(on: window)
            defer { cover.stop() }
            #expect(toolbar.items.allSatisfy { $0.isHidden })

            toolbar.insertItem(withItemIdentifier: NSToolbarItem.Identifier("extra"), at: 2)
            let extra = try #require(toolbar.items.last)
            #expect(extra.itemIdentifier.rawValue == "extra")
            try await poll("the inserted item to hide") { extra.isHidden }
        }

        /// After the last cover stops, the window is as it would be with no viewer:
        /// items the cover hid come back, an item hidden before the cover stays
        /// hidden, and an item added while covered shows.
        @Test func stoppingTheCoverRestoresTheToolbarAsIfNoViewerHadOpened() async throws {
            let items = ToolbarItems(["search", "new"], allowed: ["search", "new", "extra"])
            let window = window(items: items)
            defer { window.close() }
            let toolbar = try #require(window.toolbar)
            let toolbarItems = try #require(window.toolbar?.items)
            try #require(toolbarItems.count == 2)
            let search = toolbarItems[0]
            let alreadyHidden = toolbarItems[1]
            alreadyHidden.isHidden = true

            let cover = cover(on: window)
            #expect(search.isHidden)
            #expect(alreadyHidden.isHidden)

            search.isHidden = false
            try await poll("the shown item to hide again") { search.isHidden }

            toolbar.insertItem(withItemIdentifier: NSToolbarItem.Identifier("extra"), at: 2)
            let extra = try #require(toolbar.items.last)
            try await poll("the inserted item to hide") { extra.isHidden }

            cover.stop()
            #expect(!search.isHidden)
            #expect(alreadyHidden.isHidden)
            #expect(!extra.isHidden)
        }

        /// An item the app hides while a cover is up stays hidden after the cover
        /// stops. A new item is inserted and the app hides it, which is a change
        /// from shown to hidden the cover can see. One window, two then three items.
        @Test func anItemTheAppHidesDuringTheCoverStaysHiddenAfterTheCoverStops() async throws {
            let items = ToolbarItems(["search", "new"], allowed: ["search", "new", "extra"])
            let window = window(items: items)
            defer { window.close() }
            let toolbar = try #require(window.toolbar)
            try #require(toolbar.items.count == 2)
            let other = toolbar.items[1]

            let cover = cover(on: window)
            defer { cover.stop() }
            toolbar.insertItem(withItemIdentifier: NSToolbarItem.Identifier("extra"), at: 2)
            let extra = try #require(toolbar.items.last)
            extra.isHidden = true
            try await poll("the inserted item to stay hidden") { extra.isHidden }
            cover.stop()
            #expect(extra.isHidden)
            #expect(!other.isHidden)
        }
    }
#endif
