import HermesKit
import SwiftUI

#if os(macOS)
    import AppKit
#endif

/// A chat's pictures, opened at one of them (`pictureViewer`).
struct PictureShowing: Identifiable {
    let id = UUID()
    let contactID: Contact.ID
    let chatName: String
    /// Oldest first.
    let pictures: [ChatPicture]
    let start: Int
    /// The bytes of the picture opened, when this device had them.
    let data: Data?
}

/// One picture full size, with next and previous through its chat's others. Over the window on
/// the Mac (← and →, Esc, pinch or ⌘+ and ⌘−); full screen on iPhone (swipe across to move,
/// pinch to zoom, swipe down to close). Only the picture shown is read and decoded, so a long
/// chat's pictures don't all sit in memory.
struct PictureViewer: View {
    let showing: PictureShowing
    /// A room file's bytes, from the room that keeps it.
    let readRoomFile: @MainActor (LibraryItem) async throws -> Data
    /// Closes the viewer and scrolls the chat to the picture's message.
    let showInChat: (ChatPicture) -> Void
    let close: () -> Void

    @Environment(\.media) private var store
    @State private var index: Int
    @State private var loaded: Loaded?
    @State private var problem: String?
    @State private var attempt = 0
    @State private var zoom = PictureZoom()
    @GestureState private var pinch: CGFloat = 1
    @GestureState private var drag: CGSize = .zero
    /// What an action just did, such as "Copied", for a moment.
    @State private var note: String?
    #if os(macOS)
        @State private var saving = false
        /// What had the keyboard before the viewer opened, such as the message box: given back on
        /// close. Left with it, Return under the viewer would send a draft you can't see.
        @State private var heldFocus: NSResponder?
    #endif

    init(
        showing: PictureShowing, readRoomFile: @escaping @MainActor (LibraryItem) async throws -> Data,
        showInChat: @escaping (ChatPicture) -> Void, close: @escaping () -> Void
    ) {
        self.showing = showing
        self.readRoomFile = readRoomFile
        self.showInChat = showInChat
        self.close = close
        _index = State(initialValue: showing.start)
    }

    /// The picture on screen, read and decoded no bigger than the screen can use.
    struct Loaded {
        let id: String
        let data: Data
        let image: Image
        /// A copy on this device, for Share.
        let file: URL?
    }

    #if os(macOS)
        static let fullPixels = 4096
    #else
        static let fullPixels = 3072
    #endif

    private var pictures: [ChatPicture] { showing.pictures }
    private var current: ChatPicture { pictures[min(index, pictures.count - 1)] }
    private var shown: Loaded? { loaded?.id == current.id ? loaded : nil }
    private var spoken: String {
        ChatPicture.spoken(current, at: index, of: pictures.count, chatName: showing.chatName)
    }

    private struct LoadKey: Hashable {
        let id: String
        let attempt: Int
    }

    var body: some View {
        ZStack {
            Color.black.opacity(backdropOpacity).ignoresSafeArea()
            stage
            chrome
        }
        // The same dark room in light and dark mode, as Photos shows pictures.
        .environment(\.colorScheme, .dark)
        // VoiceOver stays in the viewer, not the chat behind it.
        .accessibilityAddTraits(.isModal)
        .task(id: LoadKey(id: current.id, attempt: attempt)) { await load() }
        .onChange(of: index) {
            zoom = PictureZoom()
            // Let go of the last picture before the next is read.
            loaded = nil
            AccessibilityNotification.Announcement(spoken).post()
        }
        #if os(macOS)
            .onKeyEvents(.keyDown) { event in key(event) }
            .onAppear {
                guard let window = NSApp.keyWindow else { return }
                heldFocus = window.firstResponder
                window.makeFirstResponder(nil)
            }
            .onDisappear {
                if let heldFocus, let window = NSApp.keyWindow, window.firstResponder === window {
                    window.makeFirstResponder(heldFocus)
                }
                heldFocus = nil
            }
            .focusedSceneValue(\.pictureZoom, PictureZoomCommand(zoom: $zoom))
            .fileExporter(
                isPresented: $saving, item: shown?.data ?? Data(),
                contentTypes: [PictureActions.type(of: current.name) ?? .data], defaultFilename: current.name
            ) { _ in }
        #else
            .statusBarHidden()
        #endif
    }

    /// Fades as you swipe a picture down to close it.
    private var backdropOpacity: Double {
        #if os(iOS)
            guard !zoom.isZoomed, drag.height > 0 else { return 0.94 }
            return 0.94 * max(0.3, 1 - drag.height / 400)
        #else
            0.9
        #endif
    }

    // MARK: - The picture

    private var stage: some View {
        GeometryReader { geometry in
            Group {
                if let shown {
                    shown.image.resizable().scaledToFit()
                } else if let problem {
                    VStack(spacing: 10) {
                        Text(problem).multilineTextAlignment(.center)
                        Button("Try Again") { attempt += 1 }
                            .buttonStyle(.clickable(.bordered))
                    }
                    .scaledFont(size: 13)
                    .foregroundStyle(.white.opacity(0.8))
                    .padding(.horizontal, 32)
                } else if let placeholder {
                    placeholder.resizable().scaledToFit()
                        .overlay { ProgressView().controlSize(.small) }
                } else {
                    ProgressView().controlSize(.small)
                }
            }
            .padding(Self.margin)
            .scaleEffect(zoom.scale * pinch)
            .offset(position)
            .frame(width: geometry.size.width, height: geometry.size.height)
            .contentShape(Rectangle())
            .gesture(magnify)
            .simultaneousGesture(dragging(in: geometry.size))
            .onTapGesture(count: 2) { withAnimation(.smooth(duration: 0.2)) { zoom.toggle() } }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: spoken))
        .accessibilityValue(Text(verbatim: current.name))
        .accessibilityAddTraits(.isImage)
        .accessibilityAdjustableAction { direction in
            switch direction {
            case .increment: step(1)
            case .decrement: step(-1)
            @unknown default: break
            }
        }
        .accessibilityAction(.escape, close)
        .accessibilityActions { actions }
    }

    #if os(macOS)
        /// Room for the bar above and the arrows beside.
        private static let margin = EdgeInsets(top: 64, leading: 72, bottom: 32, trailing: 72)
    #else
        private static let margin = EdgeInsets()
    #endif

    /// A small copy the chat already decoded, shown while the full one loads.
    private var placeholder: Image? {
        for pixels in [1400, 400] {
            let key = DecodedImages.key(current.source, profile: current.profile, maxPixels: pixels)
            if let entry = DecodedImages.shared.entry(key) { return entry.image }
        }
        return nil
    }

    private var position: CGSize {
        if zoom.isZoomed {
            return CGSize(width: zoom.offset.width + drag.width, height: zoom.offset.height + drag.height)
        }
        #if os(iOS)
            // Follows your finger across, or down to close.
            if abs(drag.width) > abs(drag.height) { return CGSize(width: drag.width, height: 0) }
            return CGSize(width: 0, height: max(0, drag.height))
        #else
            return .zero
        #endif
    }

    private var magnify: some Gesture {
        MagnifyGesture()
            .updating($pinch) { value, pinch, _ in pinch = value.magnification }
            .onEnded { value in zoom.set(zoom.scale * value.magnification) }
    }

    /// Zoomed in, a drag moves the picture. At full size on iPhone, across moves to the next or
    /// previous one, and down closes.
    private func dragging(in size: CGSize) -> some Gesture {
        DragGesture(minimumDistance: 12)
            .updating($drag) { value, drag, _ in drag = value.translation }
            .onEnded { value in
                let moved = value.translation
                if zoom.isZoomed {
                    zoom.move(by: moved, in: size)
                    return
                }
                #if os(iOS)
                    if abs(moved.width) > abs(moved.height), abs(moved.width) > 60 {
                        step(moved.width < 0 ? 1 : -1)
                    } else if moved.height > 120 {
                        close()
                    }
                #endif
            }
    }

    private func step(_ by: Int) {
        let next = index + by
        guard pictures.indices.contains(next) else { return }
        index = next
    }

    // MARK: - Reading

    private func load() async {
        problem = nil
        let picture = current
        do {
            let data = try await bytes(of: picture)
            guard let decoded = await MediaLoading.decodedAway(data, maxPixels: Self.fullPixels) else {
                problem = String(localized: "This isn't an image Usual Bot can show.")
                return
            }
            guard picture.id == current.id else { return }
            // Only the picture shown stays: the one before lets go here.
            loaded = Loaded(
                id: picture.id, data: data, image: decoded.image,
                file: MediaLoading.temporaryFile(data, name: picture.name))
        } catch is CancellationError {
            // You moved on to another picture.
        } catch {
            guard picture.id == current.id else { return }
            problem = AppModel.describe(error)
        }
    }

    /// The bytes this device has (the opened picture's, or what the chat read for its small
    /// copy), else from the gateway, the room or the web.
    private func bytes(of picture: ChatPicture) async throws -> Data {
        if picture.id == pictures[showing.start].id, let data = showing.data { return data }
        for pixels in [1400, 400] {
            let key = DecodedImages.key(picture.source, profile: picture.profile, maxPixels: pixels)
            if let entry = DecodedImages.shared.entry(key) { return entry.data }
        }
        if let item = picture.item, item.roomFile != nil { return try await readRoomFile(item) }
        return try await MediaLoading.data(picture.source, store: store, profile: picture.profile)
    }

    // MARK: - Around the picture

    @ViewBuilder private var actions: some View {
        if problem != nil {
            Button("Try Again") { attempt += 1 }
        }
        if current.itemID != nil {
            Button("Show in Chat", systemImage: "text.bubble") { showInChat(current) }
        }
        if let shown {
            Button("Copy", systemImage: "doc.on.doc") {
                PictureActions.copy(shown.data, name: current.name)
                tell(String(localized: "Copied"))
            }
            #if os(macOS)
                Button("Save As…", systemImage: "square.and.arrow.down") { saving = true }
            #else
                Button("Save to Photos", systemImage: "square.and.arrow.down") { save(shown.data) }
            #endif
            if let file = shown.file {
                ShareLink(item: file) { Label("Share", systemImage: "square.and.arrow.up") }
            }
        }
    }

    private var chrome: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                PictureViewerButton(title: "Close", systemImage: "xmark", shortcut: .escape, action: close)
                    .keyboardShortcut(.cancelAction)
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: current.name)
                        .scaledFont(size: 14, weight: .semibold)
                        .lineLimit(1)
                        .truncationMode(.middle)
                    Text(verbatim: caption)
                        .scaledFont(size: 12)
                        .foregroundStyle(.white.opacity(0.7))
                        .lineLimit(1)
                }
                .foregroundStyle(.white)
                .accessibilityHidden(true)
                Spacer(minLength: 8)
                #if os(macOS)
                    HStack(spacing: 8) { actionButtons }
                #endif
            }
            .padding(.horizontal, 16)
            .padding(.top, 12)
            // The white name stays readable over a light picture.
            .padding(.bottom, 20)
            .background {
                LinearGradient(colors: [.black.opacity(0.55), .clear], startPoint: .top, endPoint: .bottom)
                    .ignoresSafeArea(edges: .top)
                    .allowsHitTesting(false)
            }
            Spacer(minLength: 0)
            if let note {
                Text(verbatim: note)
                    .scaledFont(size: 13, weight: .medium)
                    .foregroundStyle(.white)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 8)
                    .glassEffect(.regular, in: Capsule())
                    .padding(.bottom, 12)
                    .transition(.opacity)
            }
            #if os(iOS)
                HStack(spacing: 20) { actionButtons }
                    .padding(.bottom, 8)
            #endif
        }
        .overlay { stepButtons }
        .opacity(chromeHidden ? 0 : 1)
        .animation(.easeOut(duration: 0.15), value: zoom.isZoomed)
        .animation(.easeOut(duration: 0.2), value: note)
    }

    /// iPhone: out of the way while you zoom in or swipe down. The Mac keeps its Close button.
    private var chromeHidden: Bool {
        #if os(iOS)
            zoom.isZoomed || drag.height > 20
        #else
            false
        #endif
    }

    /// "3 of 12 · from Forge · Yesterday".
    private var caption: String {
        var parts = [String(localized: "\(index + 1) of \(pictures.count)")]
        if let from = current.from(chatName: showing.chatName) { parts.append(from) }
        if let date = current.date { parts.append(ContactRow.stamp(for: date)) }
        return parts.joined(separator: " · ")
    }

    @ViewBuilder private var actionButtons: some View {
        if current.itemID != nil {
            PictureViewerButton(title: "Show in Chat", systemImage: "text.bubble") { showInChat(current) }
        }
        PictureViewerButton(title: "Copy", systemImage: "doc.on.doc", shortcut: TipShortcut("c")) {
            guard let shown else { return }
            PictureActions.copy(shown.data, name: current.name)
            tell(String(localized: "Copied"))
        }
        .disabled(shown == nil)
        #if os(macOS)
            PictureViewerButton(title: "Save As…", systemImage: "square.and.arrow.down") { saving = true }
                .disabled(shown == nil)
        #else
            PictureViewerButton(title: "Save to Photos", systemImage: "square.and.arrow.down") {
                if let shown { save(shown.data) }
            }
            .disabled(shown == nil)
        #endif
        if let file = shown?.file {
            ShareLink(item: file) { PictureViewerButton.icon("square.and.arrow.up") }
                .buttonStyle(.clickable)
                .tip("Share")
                .accessibilityLabel(Text("Share"))
        }
    }

    /// Previous and next at the sides; on iPhone you swipe, so they're the Mac's.
    @ViewBuilder private var stepButtons: some View {
        #if os(macOS)
            HStack {
                PictureViewerButton(
                    title: "Previous Picture", systemImage: "chevron.left",
                    shortcut: TipShortcut(.leftArrow, modifiers: []),
                    tipShown: index > 0
                ) { step(-1) }
                .opacity(index > 0 ? 1 : 0)
                .disabled(index == 0)
                Spacer()
                PictureViewerButton(
                    title: "Next Picture", systemImage: "chevron.right",
                    shortcut: TipShortcut(.rightArrow, modifiers: []),
                    tipShown: index < pictures.count - 1
                ) { step(1) }
                .opacity(index < pictures.count - 1 ? 1 : 0)
                .disabled(index >= pictures.count - 1)
            }
            .padding(.horizontal, 16)
        #endif
    }

    private func tell(_ text: String) {
        note = text
        AccessibilityNotification.Announcement(text).post()
        Task {
            try? await Task.sleep(for: .seconds(1.6))
            if note == text { note = nil }
        }
    }

    #if os(iOS)
        private func save(_ data: Data) {
            Task {
                do {
                    try await PictureActions.saveToPhotos(data)
                    tell(String(localized: "Saved to Photos"))
                } catch {
                    tell(AppModel.describe(error))
                }
            }
        }
    #endif

    #if os(macOS)
        /// ← and → move, Esc closes, ⌘+ (or ⌘=), ⌘− and ⌘0 zoom, ⌘C copies the picture. Taken
        /// before the window's own keys, so the chat behind doesn't scroll or zoom. Every other key
        /// without ⌘ stops here, so nothing under the viewer is typed into; ⌘ keys go on to the menus.
        private func key(_ event: NSEvent) -> Bool {
            let modifiers = event.modifierFlags.intersection([.command, .option, .control, .shift])
            guard modifiers.contains(.command) else {
                if modifiers.isEmpty {
                    switch event.keyCode {
                    case 123: step(-1)
                    case 124: step(1)
                    case 53: close()
                    default: break
                    }
                }
                return true
            }
            guard modifiers.subtracting(.shift) == .command else { return false }
            switch event.charactersIgnoringModifiers {
            case "=", "+": withAnimation(.smooth(duration: 0.15)) { zoom.zoomIn() }
            case "-": withAnimation(.smooth(duration: 0.15)) { zoom.zoomOut() }
            case "0": withAnimation(.smooth(duration: 0.15)) { zoom = PictureZoom() }
            case "c" where modifiers == .command:
                guard let shown else { return true }
                PictureActions.copy(shown.data, name: current.name)
                tell(String(localized: "Copied"))
            default: return false
            }
            return true
        }
    #endif
}

/// A round glass button over the picture.
struct PictureViewerButton: View {
    let title: String.LocalizationValue
    let systemImage: String
    var shortcut: TipShortcut?
    /// Off while the button is see-through, as Previous is on the first picture.
    var tipShown = true
    let action: () -> Void

    var body: some View {
        Button(action: action) { Self.icon(systemImage) }
            .buttonStyle(.clickable)
            .tip(tipShown ? String(localized: title) : "", shortcut: shortcut)
            .accessibilityLabel(Text(String(localized: title)))
    }

    static func icon(_ systemImage: String) -> some View {
        Image(systemName: systemImage)
            .zoomedFont(size: 15, weight: .semibold)
            .foregroundStyle(.white)
            .zoomedFrame(width: 38, height: 38)
            .glassEffect(.regular, in: Circle())
            .contentShape(Circle())
    }
}

#if os(macOS)
    /// The open picture's zoom, for View › Zoom In, Zoom Out and Actual Size while it shows.
    struct PictureZoomCommand {
        let zoom: Binding<PictureZoom>
    }

    extension FocusedValues {
        @Entry var pictureZoom: PictureZoomCommand?
    }
#endif
