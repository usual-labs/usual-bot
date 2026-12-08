import SwiftUI

/// A routine page shown in place in a Mac side panel (the Bot's profile, the Routines window)
/// rather than as a sheet over the chat. `close` takes you back from the routine's first page.
struct RoutinePanel {
    let close: () -> Void
}

extension EnvironmentValues {
    /// Set where routine pages show in a side panel; `nil` shows them as sheets.
    @Entry var routinePanel: RoutinePanel? = nil
}

/// A routine page's frame: `SheetForm` in a sheet; in a side panel, the title at the top and the
/// buttons along the bottom, since a panel has no sheet bar to put them in.
struct RoutineForm<Content: View>: View {
    let title: Text
    var back: SheetBack? = nil
    var cancel: (() -> Void)? = nil
    var action: SheetAction? = nil
    var busy: LocalizedStringKey? = nil
    @ViewBuilder var content: () -> Content

    @Environment(\.routinePanel) private var panel

    var body: some View {
        if panel != nil {
            #if os(macOS)
                inPanel
            #else
                sheet
            #endif
        } else {
            sheet
        }
    }

    private var sheet: some View {
        SheetForm(title: title, back: back, cancel: cancel, action: action, busy: busy, content: content)
    }

    #if os(macOS)
        private var inPanel: some View {
            content()
                .formStyle(.grouped)
                .thinScroller()
                .safeAreaInset(edge: .top, spacing: 0) {
                    title
                        .scaledFont(size: 17, weight: .semibold)
                        .foregroundStyle(Theme.ink)
                        .lineLimit(2)
                        .accessibilityAddTraits(.isHeader)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        // Level with the panel's round buttons, between them.
                        .padding(.leading, SidePanelIcon.size + 22)
                        .padding(.trailing, 2 * SidePanelIcon.size + 24)
                        .padding(.top, 14)
                        .padding(.bottom, 8)
                }
                .safeAreaInset(edge: .bottom, spacing: 0) {
                    if back != nil || cancel != nil || action != nil {
                        buttons
                    }
                }
        }

        private var buttons: some View {
            HStack(spacing: 8) {
                if let back {
                    Button("Back", systemImage: "chevron.backward", action: back.perform)
                        .accessibilityLabel(back.label)
                        .keyboardShortcut(cancel == nil ? .cancelAction : nil)
                        .disabled(busy != nil)
                }
                Spacer(minLength: 8)
                if let busy {
                    HStack(spacing: 6) {
                        ProgressView().controlSize(.small)
                        Text(busy).foregroundStyle(.secondary)
                    }
                    .accessibilityElement(children: .combine)
                }
                if let cancel {
                    Button("Cancel", role: .cancel, action: cancel)
                        .keyboardShortcut(.cancelAction)
                        .disabled(busy != nil)
                }
                if let action {
                    Button(action.title, role: action.role, action: action.perform)
                        .keyboardShortcut(action.isDefault ? .defaultAction : nil)
                        .disabled(!action.isEnabled || busy != nil)
                        .buttonStyle(.inkProminent)
                }
            }
            .buttonStyle(.clickable(.bordered))
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(Theme.window)
            .overlay(alignment: .top) { Divider() }
        }
    #endif
}

extension View {
    /// A routine sheet's size on the Mac; in a side panel the panel decides.
    func routineSheetFrame(height: CGFloat = 560) -> some View {
        modifier(RoutineSheetFrame(height: height))
    }
}

private struct RoutineSheetFrame: ViewModifier {
    let height: CGFloat
    @Environment(\.routinePanel) private var panel

    func body(content: Content) -> some View {
        #if os(macOS)
            if panel == nil {
                content.zoomedFrame(width: 460, height: height)
            } else {
                content
            }
        #else
            content
        #endif
    }
}
