import Foundation
import ImageIO
import SwiftUI
import UniformTypeIdentifiers

/// Lines drawn over a picture and numbered pins with a note each. Points run from 0 to 1 across
/// the picture, so marks land in the same place at any size.
struct Markup: Equatable {
    struct Pin: Identifiable, Equatable {
        let id = UUID()
        var point: CGPoint
        var note = ""
    }

    private enum Mark: Equatable { case stroke, pin }

    private(set) var strokes: [[CGPoint]] = []
    /// Numbered from 1, in the order they were dropped.
    private(set) var pins: [Pin] = []
    /// What was added, newest last, for Undo.
    private var marks: [Mark] = []

    var isEmpty: Bool { strokes.isEmpty && pins.isEmpty }
    var canUndo: Bool { !marks.isEmpty }
    /// Each pin's note, in pin order: what goes with the picture as text.
    var notes: [String] { pins.map(\.note) }

    mutating func draw(_ points: [CGPoint]) {
        guard !points.isEmpty else { return }
        strokes.append(points.map(Self.clamped))
        marks.append(.stroke)
    }

    /// Drops a pin and returns it, to write its note.
    @discardableResult mutating func pin(at point: CGPoint) -> Pin.ID {
        let pin = Pin(point: Self.clamped(point))
        pins.append(pin)
        marks.append(.pin)
        return pin.id
    }

    mutating func setNote(_ note: String, for id: Pin.ID) {
        guard let index = pins.firstIndex(where: { $0.id == id }) else { return }
        pins[index].note = note
    }

    /// Takes back the last line or pin.
    mutating func undo() {
        switch marks.popLast() {
        case .stroke: strokes.removeLast()
        case .pin: pins.removeLast()
        case nil: break
        }
    }

    mutating func clear() { self = Markup() }

    private static func clamped(_ point: CGPoint) -> CGPoint {
        CGPoint(x: min(max(point.x, 0), 1), y: min(max(point.y, 0), 1))
    }
}

/// The marks, drawn over a picture of `size`: the same proportions in the editor and in the
/// picture that's sent, so what you see is what the Bot gets.
struct MarkupLayer: View {
    let markup: Markup
    /// The line being drawn now.
    var drawing: [CGPoint] = []

    static let ink = Color(red: 0.93, green: 0.2, blue: 0.2)

    var body: some View {
        Canvas { context, size in
            let unit = max(size.width, size.height)
            let line = max(unit * 0.006, 2)
            func place(_ point: CGPoint) -> CGPoint { CGPoint(x: point.x * size.width, y: point.y * size.height) }
            for stroke in markup.strokes + [drawing] where !stroke.isEmpty {
                if stroke.count == 1 {
                    let center = place(stroke[0])
                    context.fill(
                        Path(
                            ellipseIn: CGRect(x: center.x - line, y: center.y - line, width: 2 * line, height: 2 * line)
                        ),
                        with: .color(Self.ink))
                    continue
                }
                var path = Path()
                path.addLines(stroke.map(place))
                context.stroke(
                    path, with: .color(Self.ink), style: StrokeStyle(lineWidth: line, lineCap: .round, lineJoin: .round)
                )
            }
            let radius = max(unit * 0.022, 11)
            for (index, pin) in markup.pins.enumerated() {
                let center = place(pin.point)
                let circle = Path(
                    ellipseIn: CGRect(x: center.x - radius, y: center.y - radius, width: 2 * radius, height: 2 * radius)
                )
                context.fill(circle, with: .color(Self.ink))
                context.stroke(circle, with: .color(.white), lineWidth: radius * 0.15)
                context.draw(
                    Text(verbatim: String(index + 1))
                        .font(.system(size: radius * 1.1, weight: .bold, design: .rounded))
                        .foregroundStyle(.white),
                    at: center)
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

enum MarkupRendering {
    /// The longest side of a marked-up picture: plenty for the Bot to read, and small to send.
    static let maxPixels = 2048

    /// The picture with its marks drawn in, as PNG when it was one and JPEG otherwise, and its
    /// new name; `nil` when it can't be drawn.
    @MainActor static func render(
        _ image: Image, pixels: CGSize, markup: Markup, name: String
    ) -> (data: Data, name: String)? {
        let png = (name as NSString).pathExtension.lowercased() == "png"
        let renderer = ImageRenderer(
            content: ZStack {
                image.resizable()
                MarkupLayer(markup: markup)
            }
            .frame(width: pixels.width, height: pixels.height))
        renderer.scale = 1
        guard let picture = renderer.cgImage else { return nil }
        let output = NSMutableData()
        let type = png ? UTType.png : UTType.jpeg
        guard
            let destination = CGImageDestinationCreateWithData(
                output as CFMutableData, type.identifier as CFString, 1, nil)
        else { return nil }
        CGImageDestinationAddImage(
            destination, picture, png ? nil : [kCGImageDestinationLossyCompressionQuality: 0.9] as CFDictionary)
        guard CGImageDestinationFinalize(destination) else { return nil }
        let base = (name as NSString).deletingPathExtension
        return (output as Data, (base.isEmpty ? "Picture" : base) + (png ? ".png" : ".jpg"))
    }
}
