import HermesKit
import SwiftUI

/// Mark up a picture waiting in the message box before it goes: draw on it, and drop numbered
/// pins with a short note each. Done puts the marked-up copy in its place, with the notes to send
/// as text; Cancel leaves the picture as it was.
struct MarkupSheet: View {
    /// The picture as you attached it: marks always start from it, so marking up again doesn't
    /// draw over the last marks.
    let original: Attachment
    let done: (_ marked: Attachment?, _ markup: Markup) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var markup: Markup
    @State private var picture: (image: Image, pixels: CGSize)?
    @State private var failed = false
    /// The marks couldn't be drawn into the picture.
    @State private var renderFailed = false
    @State private var tool = Tool.draw
    @State private var drawing: [CGPoint] = []
    @FocusState private var focusedPin: Markup.Pin.ID?

    enum Tool: Hashable { case draw, pin }

    /// `markup`: marks made on it before, to carry on with.
    init(original: Attachment, markup: Markup, done: @escaping (Attachment?, Markup) -> Void) {
        self.original = original
        self.done = done
        _markup = State(initialValue: markup)
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                canvas
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .padding(12)
                tools
                Divider()
                notes
            }
            .background(Theme.pane)
            .navigationTitle("Mark Up")
            #if os(iOS)
                .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done", action: finish).disabled(picture == nil)
                }
            }
        }
        .tint(Theme.ink)
        #if os(macOS)
            .frame(minWidth: 560, idealWidth: 760, minHeight: 560, idealHeight: 720)
        #else
            // A swipe down is a line drawn, not a way to lose the marks.
            .interactiveDismissDisabled()
        #endif
        .task {
            picture = await MediaLoading.decodedAway(original.data, maxPixels: MarkupRendering.maxPixels)
            failed = picture == nil
        }
    }

    // MARK: - The picture

    @ViewBuilder private var canvas: some View {
        if let picture {
            GeometryReader { geometry in
                let size = Self.fitted(picture.pixels, in: geometry.size)
                ZStack {
                    picture.image.resizable()
                    MarkupLayer(markup: markup, drawing: drawing)
                }
                .frame(width: size.width, height: size.height)
                .contentShape(Rectangle())
                .gesture(marking(in: size))
                .position(x: geometry.size.width / 2, y: geometry.size.height / 2)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text(verbatim: spokenPicture))
                .accessibilityAddTraits(.isImage)
                .accessibilityAction(named: Text("Add Pin in the Middle")) {
                    focusedPin = markup.pin(at: CGPoint(x: 0.5, y: 0.5))
                }
            }
        } else if failed {
            Text("This picture can't be marked up. You can still send it as it is.")
                .scaledFont(size: 13)
                .foregroundStyle(Theme.secondaryInk)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 32)
        } else {
            ProgressView().controlSize(.small)
        }
    }

    /// "Picture with 2 pins: 1, the button is cut off. 2, no note yet."
    private var spokenPicture: String {
        guard !markup.pins.isEmpty else {
            return markup.strokes.isEmpty
                ? String(localized: "Picture, not marked yet") : String(localized: "Picture with drawing")
        }
        let pins = markup.pins.enumerated().map { index, pin in
            "\(index + 1), " + (pin.note.isEmpty ? String(localized: "no note yet") : pin.note)
        }
        return String(localized: "Picture with \(markup.pins.count) pins: ") + pins.joined(separator: ". ")
    }

    /// Draws a line as you drag; with Pin, drops a pin where you let go.
    private func marking(in size: CGSize) -> some Gesture {
        DragGesture(minimumDistance: 0)
            .onChanged { value in
                guard tool == .draw else { return }
                drawing.append(Self.unit(value.location, in: size))
            }
            .onEnded { value in
                switch tool {
                case .draw:
                    markup.draw(drawing)
                    drawing = []
                case .pin:
                    focusedPin = markup.pin(at: Self.unit(value.location, in: size))
                }
            }
    }

    static func unit(_ point: CGPoint, in size: CGSize) -> CGPoint {
        guard size.width > 0, size.height > 0 else { return .zero }
        return CGPoint(x: point.x / size.width, y: point.y / size.height)
    }

    /// `pixels`' shape, as big as fits in `space`.
    static func fitted(_ pixels: CGSize, in space: CGSize) -> CGSize {
        guard pixels.width > 0, pixels.height > 0 else { return space }
        let scale = min(space.width / pixels.width, space.height / pixels.height)
        return CGSize(width: pixels.width * scale, height: pixels.height * scale)
    }

    // MARK: - Tools and notes

    private var tools: some View {
        HStack(spacing: 12) {
            Picker("Tool", selection: $tool) {
                Label("Draw", systemImage: "scribble").tag(Tool.draw)
                Label("Pin", systemImage: "mappin").tag(Tool.pin)
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .fixedSize()
            Spacer(minLength: 0)
            Button("Undo", systemImage: "arrow.uturn.backward") { markup.undo() }
                // Not while a note is being typed: ⌘Z there undoes the typing, not the last pin.
                .keyboardShortcut(focusedPin == nil ? KeyboardShortcut("z") : nil)
                .disabled(!markup.canUndo)
            Button("Clear", systemImage: "trash") { markup.clear() }
                .disabled(markup.isEmpty)
        }
        .buttonStyle(.clickable(.bordered))
        .padding(.horizontal, 16)
        .padding(.bottom, 10)
    }

    @ViewBuilder private var notes: some View {
        if renderFailed {
            Text("The marks couldn't be drawn into the picture. Try Done again, or Cancel to send it as it is.")
                .scaledFont(size: 12.5)
                .foregroundStyle(Theme.secondaryInk)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding([.horizontal, .top], 16)
        }
        if markup.pins.isEmpty {
            Text(
                tool == .pin
                    ? "Tap the picture to drop a numbered pin, then write what it's about."
                    : "Draw on the picture, or pick Pin to drop numbered notes. The notes go with the picture as text."
            )
            .scaledFont(size: 12.5)
            .foregroundStyle(Theme.secondaryInk)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
        } else {
            ScrollView {
                VStack(spacing: 8) {
                    ForEach(Array(markup.pins.enumerated()), id: \.element.id) { index, pin in
                        HStack(spacing: 10) {
                            Text(verbatim: String(index + 1))
                                .scaledFont(size: 12, weight: .bold)
                                .foregroundStyle(.white)
                                .frame(width: 22, height: 22)
                                .background(MarkupLayer.ink, in: Circle())
                                .accessibilityHidden(true)
                            TextField(
                                String(localized: "Note for pin \(index + 1)"),
                                text: Binding(get: { pin.note }, set: { markup.setNote($0, for: pin.id) })
                            )
                            .textFieldStyle(.roundedBorder)
                            .textInputTint()
                            .focused($focusedPin, equals: pin.id)
                            .accessibilityLabel(Text("Pin \(index + 1)"))
                        }
                    }
                }
                .padding(16)
            }
            .frame(maxHeight: 180)
        }
    }

    private func finish() {
        guard let picture else { return }
        // Nothing marked: the picture as it was, and no notes.
        guard !markup.isEmpty else {
            done(nil, markup)
            dismiss()
            return
        }
        guard
            let rendered = MarkupRendering.render(
                picture.image, pixels: picture.pixels, markup: markup, name: original.name)
        else {
            renderFailed = true
            return
        }
        done(Attachment(name: rendered.name, data: rendered.data, notes: markup.notes), markup)
        dismiss()
    }
}
