import CoreGraphics
import Foundation
import HermesKit
import ImageIO

#if os(iOS)
    import SwiftUI
    import UIKit
    import Vision
    import VisionKit
#endif

/// A scanned document for the message box: its pages as one PDF, and the words on them, read on
/// this device, as a text file beside it. Hermes passes a PDF to the Bot as a file to open with its
/// tools; the text file it reads as part of the message, so the Bot needn't run OCR of its own.
enum ScannedDocument {
    /// Pages are drawn 612 points wide, a US Letter page's width; the height keeps their shape.
    nonisolated static let pageWidth: CGFloat = 612

    /// The PDF, then the text when any was found. `pages` are JPEG images, one per page.
    nonisolated static func attachments(pages: [Data], text: [String]) -> [Attachment] {
        guard let pdf = pdf(from: pages) else { return [] }
        var attachments = [Attachment(name: "Scan.pdf", data: pdf)]
        let words = textFile(text)
        if !words.isEmpty { attachments.append(Attachment(name: "Scan text.txt", data: Data(words.utf8))) }
        return attachments
    }

    /// Each page's words under its number, so the Bot can tell where one ends.
    nonisolated static func textFile(_ pages: [String]) -> String {
        let found = pages.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
        guard found.contains(where: { !$0.isEmpty }) else { return "" }
        guard found.count > 1 else { return found[0] + "\n" }
        return found.enumerated().map { index, words in
            "Page \(index + 1)\n\n" + (words.isEmpty ? "(no text found)" : words)
        }.joined(separator: "\n\n") + "\n"
    }

    /// The JPEGs drawn as they are into a PDF, one page each: Core Graphics keeps a JPEG's own
    /// bytes, so the PDF is about the size of its pictures.
    nonisolated static func pdf(from pages: [Data]) -> Data? {
        let output = NSMutableData()
        guard let consumer = CGDataConsumer(data: output as CFMutableData) else { return nil }
        var first = CGRect(x: 0, y: 0, width: pageWidth, height: pageWidth * 11 / 8.5)
        guard let context = CGContext(consumer: consumer, mediaBox: &first, nil) else { return nil }
        var drawn = 0
        for page in pages {
            guard let source = CGImageSourceCreateWithData(page as CFData, nil),
                let image = CGImageSourceCreateImageAtIndex(source, 0, nil), image.width > 0
            else { continue }
            var box = CGRect(
                x: 0, y: 0, width: pageWidth, height: pageWidth * CGFloat(image.height) / CGFloat(image.width))
            let info = [kCGPDFContextMediaBox as String: NSData(bytes: &box, length: MemoryLayout<CGRect>.size)]
            context.beginPDFPage(info as CFDictionary)
            context.draw(image, in: box)
            context.endPDFPage()
            drawn += 1
        }
        context.closePDF()
        return drawn > 0 ? output as Data : nil
    }
}

#if os(iOS)
    extension ScannedDocument {
        /// Whether this iPhone has a camera that scans.
        @MainActor static var isSupported: Bool { VNDocumentCameraViewController.isSupported }

        /// The words on one page, read on this device.
        nonisolated static func recognizedText(in page: Data) async -> String {
            var request = RecognizeTextRequest()
            request.recognitionLevel = .accurate
            request.usesLanguageCorrection = true
            guard let lines = try? await request.perform(on: page) else { return "" }
            return lines.compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
        }

        /// The scan's attachments, made away from the main thread.
        nonisolated static func attachments(pages: [Data]) async -> [Attachment] {
            var text: [String] = []
            for page in pages { text.append(await recognizedText(in: page)) }
            return attachments(pages: pages, text: text)
        }
    }

    /// The system's document camera. The pages come back as JPEGs; turning them into a PDF and
    /// reading their words happens after it closes. The camera asks for permission itself, the
    /// first time it opens.
    struct DocumentScanner: UIViewControllerRepresentable {
        /// The scanned pages, as JPEGs.
        let scanned: ([Data]) -> Void
        @Environment(\.dismiss) private var dismiss

        func makeUIViewController(context: Context) -> VNDocumentCameraViewController {
            let camera = VNDocumentCameraViewController()
            camera.delegate = context.coordinator
            return camera
        }

        func updateUIViewController(_ camera: VNDocumentCameraViewController, context: Context) {}

        func makeCoordinator() -> Coordinator { Coordinator(self) }

        @MainActor final class Coordinator: NSObject {
            let parent: DocumentScanner
            init(_ parent: DocumentScanner) { self.parent = parent }
        }
    }

    extension DocumentScanner.Coordinator: @preconcurrency VNDocumentCameraViewControllerDelegate {
        func documentCameraViewController(
            _ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan
        ) {
            // 0.7 keeps a page's text sharp at about half a megabyte.
            let pages = (0..<scan.pageCount).compactMap { scan.imageOfPage(at: $0).jpegData(compressionQuality: 0.7) }
            parent.dismiss()
            if !pages.isEmpty { parent.scanned(pages) }
        }

        func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
            parent.dismiss()
        }

        func documentCameraViewController(
            _ controller: VNDocumentCameraViewController, didFailWithError error: any Error
        ) {
            parent.dismiss()
        }
    }
#endif
