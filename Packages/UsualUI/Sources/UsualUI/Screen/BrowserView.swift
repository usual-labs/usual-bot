import HermesKit
import SwiftUI

/// An agent's browser, live and watch only: the tab it has open along the top, the page below,
/// scaled to fit. A Mac window of its own; a full-screen cover on iPhone, where you pinch to zoom.
struct BrowserView: View {
    let contact: Contact
    let browser: BotBrowser
    /// The agent's chat, to say when it's browsing.
    let thread: ChatThread?
    var close: (() -> Void)? = nil

    @Environment(\.gatewayOnline) private var isOnline
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.motionPaused) private var outOfSight
    @AppStorage(BrowserPicture.qualityKey) private var quality = BrowserPicture.Quality.standard.rawValue
    @AppStorage(BrowserPicture.densityKey) private var density = 1
    /// The agent browsed while this view waited and the page never came: it used a browser the
    /// plugin can't show, as Hermes does when it can't open your real profile.
    @State private var browsedUnseen = false

    var body: some View {
        VStack(spacing: 0) {
            bar
            Divider()
            stage
        }
        .background(Theme.window)
        .task(id: contact.id) {
            if browser.connection == .idle { browser.connect() }
        }
        .onDisappear { browser.disconnect() }
        // Each frame was decoded and drawn, in a window nobody could see.
        .onChange(of: outOfSight, initial: true) { browser.isSeen = !outOfSight }
        // iOS cuts the socket in the background; come back to a live page.
        .onChange(of: scenePhase) { _, phase in
            if phase == .active, case .failed = browser.connection { browser.connect() }
        }
        // The gateway is back: pick the page up again.
        .onChange(of: isOnline) { _, online in
            if online, case .failed = browser.connection { browser.connect() }
        }
        // A new picture quality or density in Settings: the feed takes it when it opens.
        .onChange(of: "\(quality) \(density)") {
            if browser.connection != .idle { browser.connect() }
        }
        .onChange(of: thread?.state.isUsingBrowser == true) { _, browsing in
            if !browsing, browser.connection == .waiting { browsedUnseen = true }
        }
        .onChange(of: browser.connection) { _, connection in
            if connection == .live { browsedUnseen = false }
        }
    }

    // MARK: - Bar

    private var bar: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 10) {
                if let close {
                    Button("Close", systemImage: "xmark", action: close)
                        .labelStyle(.iconOnly)
                        .buttonStyle(.clickable(.borderless))
                        .zoomedFrame(width: 32, height: 32)
                        .macTip("Close", hint: false)
                }
                pill
                if let page = browser.page, browser.connection == .live { tab(page) }
                Spacer(minLength: 0)
            }
            if !isOnline {
                Text("Offline. The page may be out of date until the gateway is back.")
                    .scaledFont(size: 12)
                    .foregroundStyle(Theme.secondaryInk)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var pill: some View {
        let browsing = thread?.state.isUsingBrowser == true
        let (text, tint): (LocalizedStringKey, Color) =
            switch browser.connection {
            case .live: browsing ? ("\(contact.name) is browsing", Theme.online) : ("Watching", Theme.secondaryInk)
            case .waiting: ("Browser closed", Theme.secondaryInk)
            default: ("Not connected", Theme.secondaryInk)
            }
        return HStack(spacing: 6) {
            Circle().fill(tint).zoomedFrame(width: 8, height: 8)
            Text(text).scaledFont(size: 13, weight: .medium).foregroundStyle(Theme.ink)
        }
        .padding(.horizontal, 10)
        .zoomedFrame(height: 28)
        .background(Theme.selection, in: Capsule())
        .fixedSize()
        .accessibilityElement(children: .combine)
    }

    /// The open tab: its title, and where it is.
    private func tab(_ page: BotBrowser.Page) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            if let title = page.title, !title.isEmpty {
                Text(verbatim: title).scaledFont(size: 13, weight: .medium).foregroundStyle(Theme.ink)
            }
            if let url = page.url, !url.isEmpty {
                Text(verbatim: url).scaledFont(size: 12).foregroundStyle(Theme.secondaryInk)
                    .truncationMode(.middle)
                    .textSelection(.enabled)
            }
        }
        .lineLimit(1)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(Text("Open tab"))
        .accessibilityValue(Text(verbatim: [page.title, page.url].compactMap { $0 }.joined(separator: ", ")))
    }

    // MARK: - Page

    private var stage: some View {
        ZStack {
            Color.black
            if let frame = browser.frame {
                BrowserCanvas(frame: frame, name: contact.name)
                    .opacity(browser.connection == .live ? 1 : 0.4)
            }
            overlay
        }
    }

    @ViewBuilder private var overlay: some View {
        switch browser.connection {
        case .connecting:
            label {
                ProgressView().controlSize(.small).tint(.white)
            } text: {
                Text("Connecting to the browser…")
            }
        case .waiting:
            VStack(spacing: 6) {
                if browsedUnseen {
                    Text("\(contact.name) browsed in a browser this window can't show")
                        .scaledFont(size: 15, weight: .semibold)
                    Text(
                        "Hermes uses a fresh browser when it can't open your real profile, and only that profile shows here. The gateway's agent log says why: look for “real-profile unavailable”."
                    )
                    .scaledFont(size: 13)
                    .foregroundStyle(.white.opacity(0.75))
                } else {
                    Text("\(contact.name)'s browser isn't open").scaledFont(size: 15, weight: .semibold)
                    Text("It opens when \(contact.name) browses the web, and shows here as it does.")
                        .scaledFont(size: 13)
                        .foregroundStyle(.white.opacity(0.75))
                }
            }
            .multilineTextAlignment(.center)
            .foregroundStyle(.white)
            .padding(20)
            .glassEffect(.regular.tint(.black.opacity(0.4)), in: RoundedRectangle(cornerRadius: 14))
            .accessibilityElement(children: .combine)
        case .live where browser.frame == nil:
            label {
                ProgressView().controlSize(.small).tint(.white)
            } text: {
                Text("Loading the page…")
            }
        case .failed(let reason):
            VStack(spacing: 10) {
                Text(reason).multilineTextAlignment(.center)
                Button("Try Again") { browser.connect() }
                    .buttonStyle(.inkGlassProminent)
                    .disabled(!isOnline)
            }
            .padding(20)
            .glassEffect(.regular.tint(.black.opacity(0.4)), in: RoundedRectangle(cornerRadius: 14))
            .foregroundStyle(.white)
            .scaledFont(size: 13)
        case .idle:
            Button("Watch") { browser.connect() }.buttonStyle(.inkGlassProminent).disabled(!isOnline)
        case .live:
            EmptyView()
        }
    }

    private func label(@ViewBuilder icon: () -> some View, @ViewBuilder text: () -> Text) -> some View {
        HStack(spacing: 8) {
            icon()
            text()
        }
        .scaledFont(size: 13)
        .foregroundStyle(.white.opacity(0.85))
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .glassEffect(.regular.tint(.black.opacity(0.4)), in: Capsule())
        .accessibilityElement(children: .combine)
    }
}

#if os(iOS)
    /// The page, scaled to fit; pinch to zoom in on it, and drag to move around.
    private struct BrowserCanvas: UIViewRepresentable {
        let frame: CGImage
        let name: String

        func makeUIView(context: Context) -> CanvasScrollView {
            CanvasScrollView(
                label: String(localized: "\(name)'s browser"),
                hint: String(localized: "Pinch to zoom in on the page."))
        }

        func updateUIView(_ view: CanvasScrollView, context: Context) {
            view.show(frame)
        }
    }
#else
    /// The page, scaled to fit the window. The window grows to show it at full size.
    private struct BrowserCanvas: View {
        let frame: CGImage
        let name: String

        var body: some View {
            Image(decorative: frame, scale: 1)
                .resizable()
                .interpolation(.high)
                .aspectRatio(contentMode: .fit)
                .accessibilityRepresentation {
                    Text("\(name)'s browser")
                }
        }
    }
#endif

/// The Mac's window for an agent's browser (`WindowGroup(id: "bot-browser", for: Contact.ID.self)`).
public struct BotBrowserWindow: View {
    let model: AppModel
    let contactID: Contact.ID

    public init(model: AppModel, contactID: Contact.ID) {
        self.model = model
        self.contactID = contactID
    }

    public var body: some View {
        if let contact = model.contacts.first(where: { $0.id == contactID }) {
            BrowserView(contact: contact, browser: model.browser(for: contact), thread: model.thread(for: contact))
                // The app's light or dark, zoom and pointing hands, as in the main window.
                .appPreferences()
                .modifier(OutOfSightMotion())
                .environment(\.gatewayOnline, model.isOnline)
                .navigationTitle(Text("\(contact.name)'s Browser"))
                .zoomedFrame(minWidth: 480, minHeight: 360)
        } else {
            Text("This Bot isn't on the gateway anymore.")
                .foregroundStyle(Theme.secondaryInk)
                .zoomedFrame(minWidth: 480, minHeight: 360)
        }
    }
}
