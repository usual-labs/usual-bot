#if os(macOS)
    import AppKit
    import Testing

    @testable import UsualUI

    /// Two covers on one window: the first closing while the second is up must leave the
    /// toolbar's items hidden, and an item hidden before either opened must stay hidden.
    /// One window, two items, no waits.
    @MainActor @Suite(.serialized) struct ViewerToolbarCoverTests {
        private final class ToolbarItems: NSObject, NSToolbarDelegate {
            let identifiers: [NSToolbarItem.Identifier]

            init(_ names: [String]) {
                identifiers = names.map { NSToolbarItem.Identifier($0) }
            }

            func toolbarAllowedItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
                identifiers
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
            let toolbar = NSToolbar(identifier: NSToolbar.Identifier("viewer-toolbar-covers"))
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
    }
#endif
