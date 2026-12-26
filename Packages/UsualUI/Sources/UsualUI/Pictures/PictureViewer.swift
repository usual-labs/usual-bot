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
    /// iPhone: a pile's viewer holding more than one picture, so the next picture peeks.
    var peeks = false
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
    @State var index: Int
    @State private var loaded: Loaded?
    @State var problem: String?
    @State private var attempt = 0
    @State var zoom = PictureZoom()
    @GestureState var pinch: CGFloat = 1
    @GestureState var drag: CGSize = .zero
    /// What an action just did, such as "Copied", for a moment.
    @State private var note: String?
    #if os(macOS)
        @State var saving = false
        /// The bar's Share picker, which a click beside the picture dismisses without closing.
        @State var sharePicker = SharePicker()
        /// The press a click on the backdrop began with (`NSEvent.timestamp`), and when the
        /// window last came forward or a menu ended: a click that did either doesn't close.
        @State var press: (at: TimeInterval, count: Int)?
        @State var quietSince: TimeInterval = 0
        /// The "Try Again" box, which a click doesn't close the viewer through.
        @State var problemFrame: CGRect?
        /// The picture area's size and its place in the window, for scrolling and the Debug log.
        @State var stageFrame: CGRect = .zero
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
        /// Its size in pixels, as decoded: where it sits on screen.
        let pixels: CGSize
        /// A copy on this device, for Share and Open in Preview.
        let file: URL?
    }

    #if os(macOS)
        static let fullPixels = 4096
    #else
        static let fullPixels = 3072
    #endif

    var pictures: [ChatPicture] { showing.pictures }
    var current: ChatPicture { pictures[min(index, pictures.count - 1)] }
    var shown: Loaded? { loaded?.id == current.id ? loaded : nil }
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
            .onKeyEvents(.scrollWheel) { event in scroll(event) }
            .watchesForStolenClicks($quietSince)
            // The toolbar's strip is the backdrop's too: a click there closes, as beside the
            // picture, except zoomed in or while the share picker or Save panel is up.
            .coversToolbar { if !zoom.isZoomed && !isCovered { close() } }
            .background {
                PictureResponding(canCopy: { shown != nil }) { run(.copy) }
                .frame(width: 0, height: 0)
                .accessibilityHidden(true)
            }
            .onAppear { sharePicker.ended = { [quietSince = $quietSince] in quietSince.wrappedValue = Self.now } }
            .focusedSceneValue(\.pictureZoom, PictureZoomCommand(zoom: $zoom))
            .fileExporter(
                isPresented: $saving, item: shown?.data ?? Data(),
                contentTypes: [PictureActions.type(of: current.name) ?? .data], defaultFilename: current.name
            ) { _ in }
        #else
            .statusBarHidden()
        #endif
        #if os(macOS) && DEBUG
            .onChange(of: shown?.id) { logPictureFrame() }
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
            ZStack {
                #if os(iOS)
                    if peeks { peekNeighbours(in: geometry.size) }
                #endif
                picture.padding(stageMargin)
            }
            .scaleEffect(zoom.scale * pinch)
            .offset(position)
            .frame(width: geometry.size.width, height: geometry.size.height)
            .contentShape(Rectangle())
            .gesture(magnify)
            #if os(macOS)
                .simultaneousGesture(clicking(in: geometry.size))
                .simultaneousGesture(
                    SpatialTapGesture(count: 2).onEnded { value in
                        // Only on the picture: beside it, the first click already closed.
                        guard pictureFrame(in: geometry.size)?.contains(value.location) == true else { return }
                        withAnimation(.smooth(duration: 0.2)) { zoom.toggle() }
                    })
            #else
                .simultaneousGesture(dragging(in: geometry.size))
                .onTapGesture(count: 2) { withAnimation(.smooth(duration: 0.2)) { zoom.toggle() } }
            #endif
        }
        #if os(macOS)
            .coordinateSpace(.named(Self.stageSpace))
            .onGeometryChange(for: CGRect.self) {
                $0.frame(in: .global)
            } action: {
                stageFrame = $0
            }
        #endif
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

    @ViewBuilder private var picture: some View {
        Group {
            if let shown {
                withMenu(shown.image.resizable().scaledToFit())
            } else if let problem {
                VStack(spacing: 10) {
                    Text(problem).multilineTextAlignment(.center)
                    Button("Try Again") { attempt += 1 }
                        .buttonStyle(.clickable(.bordered))
                }
                .scaledFont(size: 13)
                .foregroundStyle(.white.opacity(0.8))
                .padding(.horizontal, 32)
                #if os(macOS)
                    .onGeometryChange(for: CGRect.self) {
                        $0.frame(in: .named(Self.stageSpace))
                    } action: {
                        problemFrame = $0
                    }
                    .onDisappear { problemFrame = nil }
                #endif
            } else if let placeholder {
                withMenu(placeholder.image.resizable().scaledToFit())
                    .overlay { ProgressView().controlSize(.small) }
            } else {
                ProgressView().controlSize(.small)
            }
        }
    }

    /// iPhone, a pile of more than one: 20 pt in from each side, so 12 pt of the next picture
    /// shows, 8 pt from this one. The previous shows the same way once you have moved on.
    private var peeks: Bool {
        #if os(iOS)
            showing.peeks && pictures.count > 1 && !zoom.isZoomed
        #else
            false
        #endif
    }

    private var stageMargin: EdgeInsets {
        peeks ? EdgeInsets(top: 0, leading: 20, bottom: 0, trailing: 20) : Self.margin
    }

    #if os(iOS)
        /// Each neighbour is laid out as the current picture is (20 pt in), then moved so 12 pt
        /// of it shows at the screen's edge, 8 pt from this one.
        @ViewBuilder private func peekNeighbours(in size: CGSize) -> some View {
            if index > 0 {
                peek(pictures[index - 1], in: size)
                    .offset(x: 32 - size.width)
            }
            if index + 1 < pictures.count {
                peek(pictures[index + 1], in: size)
                    .offset(x: size.width - 32)
            }
        }

        @ViewBuilder private func peek(_ picture: ChatPicture, in size: CGSize) -> some View {
            Group {
                if let entry = decoded(picture) {
                    entry.image.resizable().scaledToFit()
                } else {
                    Theme.selection
                }
            }
            .padding(.horizontal, 20)
            .frame(width: size.width, height: size.height)
        }

        private func decoded(_ picture: ChatPicture) -> DecodedImages.Entry? {
            for pixels in [1400, 400] {
                let key = DecodedImages.key(picture.source, profile: picture.profile, maxPixels: pixels)
                if let entry = DecodedImages.shared.entry(key) { return entry }
            }
            return nil
        }
    #endif

    #if os(macOS)
        /// Room for the bar above and the arrows beside; as much below as above, so the picture
        /// sits in the middle.
        static let margin = EdgeInsets(top: 64, leading: 72, bottom: 64, trailing: 72)
    #else
        static let margin = EdgeInsets()
    #endif

    /// The bar's padding around its row, at the top and the sides.
    static let barInset = EdgeInsets(top: 12, leading: 16, bottom: 0, trailing: 16)

    /// A small copy the chat already decoded, shown while the full one loads.
    var placeholder: DecodedImages.Entry? {
        // A waiting picture's name isn't a gateway path, whatever the cache holds by it.
        guard current.data == nil else { return nil }
        for pixels in [1400, 400] {
            let key = DecodedImages.key(current.source, profile: current.profile, maxPixels: pixels)
            if let entry = DecodedImages.shared.entry(key) { return entry }
        }
        return nil
    }

    var position: CGSize {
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

    func step(_ by: Int) {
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
                id: picture.id, data: data, image: decoded.image, pixels: decoded.pixels,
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
        if let data = picture.data { return data }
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
            Button("Show in Chat", systemImage: "text.bubble") { run(.showInChat) }
        }
        if let shown {
            Button("Copy", systemImage: "doc.on.doc") { run(.copy) }
            #if os(macOS)
                Button("Save As", systemImage: "square.and.arrow.down") { run(.saveAs) }
            #else
                Button("Save to Photos", systemImage: "square.and.arrow.down") { run(.saveAs) }
            #endif
            if let file = shown.file {
                ShareLink(item: file) { Label("Share", systemImage: "square.and.arrow.up") }
            }
            #if os(macOS)
                if shown.file != nil {
                    Button("Open in Preview", systemImage: "eye") { run(.openInPreview) }
                }
                if zoom.canZoomIn { Button("Zoom In", systemImage: "plus.magnifyingglass") { zoomIn() } }
                if zoom.canZoomOut { Button("Zoom Out", systemImage: "minus.magnifyingglass") { zoomOut() } }
            #endif
        }
    }

    private var chrome: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                #if os(iOS)
                    closeButton
                #endif
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: current.name)
                        .scaledFont(size: 14, weight: .semibold)
                        .lineLimit(1)
                        .truncationMode(.middle)
                        #if os(macOS)
                            // Hidden from VoiceOver with the caption; the marker is the name's frame.
                            .background(PictureNamePlace())
                        #endif
                    Text(verbatim: caption)
                        .scaledFont(size: 12)
                        // iPhone: 70% white on the picture measured under 4.5:1, and white on the
                        // buttons' glass still did, so the counter is white on the dark backing.
                        #if os(iOS)
                            .foregroundStyle(.white)
                        #else
                            .foregroundStyle(.white.opacity(0.7))
                        #endif
                        .lineLimit(1)
                }
                .foregroundStyle(.white)
                .accessibilityHidden(true)
                #if os(iOS)
                    // Glass alone stayed under 4.5:1 over Forge's blue picture header. The backing
                    // is the one the viewer's glass buttons use, for the same reason. Height is the
                    // buttons' side, so the capsule and the close button match; the two lines stay
                    // centred in that height.
                    .padding(.horizontal, 10)
                    .zoomedFrame(height: PictureViewerButton.side)
                    .glassEffect(.regular, in: Capsule())
                    .background(Theme.pictureButtonBacking, in: Capsule())
                #endif
                #if os(macOS)
                    // A click on the name doesn't reach the backdrop, which would close.
                    .contentShape(Rectangle())
                    // The caption's line leaves room below for descenders, so the block's middle
                    // sits a point under the buttons' without this.
                    .padding(.bottom, 2)
                #endif
                Spacer(minLength: 8)
                #if os(macOS)
                    // Close last, at the right, a little apart. The buttons keep their size; a
                    // long name gives way.
                    HStack(spacing: 8) {
                        actionButtons
                        zoomButtons
                        closeButton.padding(.leading, 6)
                    }
                    // One hit area for the row, up to the top of the window's content, 8 points
                    // below and out to the bar's trailing edge, so a near miss isn't the backdrop:
                    // grown by padding, which the negative padding takes back out of the layout.
                    .padding(Self.buttonRowOutset)
                    .contentShape(Rectangle())
                    .padding(Self.buttonRowInset)
                    .fixedSize()
                    .layoutPriority(1)
                #endif
            }
            .padding(.horizontal, Self.barInset.trailing)
            .padding(.top, Self.barInset.top)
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
        #if os(macOS)
            .overlay { stepButtons }
        #endif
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

    private var closeButton: some View {
        PictureViewerButton(title: "Close", systemImage: "xmark", shortcut: .escape, action: close)
            .keyboardShortcut(.cancelAction)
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
            PictureViewerButton(title: "Show in Chat", systemImage: "text.bubble") { run(.showInChat) }
        }
        PictureViewerButton(title: "Copy", systemImage: "doc.on.doc", shortcut: TipShortcut("c")) { run(.copy) }
            .disabled(shown == nil)
        #if os(macOS)
            PictureViewerButton(title: "Save As", systemImage: "square.and.arrow.down") { run(.saveAs) }
                .disabled(shown == nil)
        #else
            PictureViewerButton(title: "Save to Photos", systemImage: "square.and.arrow.down") { run(.saveAs) }
                .disabled(shown == nil)
        #endif
        if let file = shown?.file {
            #if os(macOS)
                PictureViewerButton(title: "Share", systemImage: "square.and.arrow.up") { sharePicker.show(file) }
                    .background(SharePickerAnchor(picker: sharePicker))
            #else
                ShareLink(item: file) { PictureViewerButton.icon("square.and.arrow.up") }
                    .buttonStyle(.clickable)
                    .tip("Share")
                    .accessibilityLabel(Text("Share"))
            #endif
        }
    }

    func tell(_ text: String) {
        note = text
        AccessibilityNotification.Announcement(text).post()
        Task {
            try? await Task.sleep(for: .seconds(1.6))
            if note == text { note = nil }
        }
    }

    #if os(iOS)
        func save(_ data: Data) {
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
}
