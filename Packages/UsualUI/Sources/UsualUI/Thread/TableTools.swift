import Foundation
import SwiftUI

#if canImport(AppKit)
    import AppKit
#else
    import UIKit
#endif

/// Which column a table is sorted by, and which way.
struct TableSort: Equatable {
    let column: Int
    let ascending: Bool
}

extension MarkdownTable {
    /// The rows ordered by `sort`'s column. Numbers sort as numbers ("~$40 a month" is 40, "1,200"
    /// is 1200) and come before words; empty cells go last either way; equal rows keep their order.
    func sorted(by sort: TableSort) -> MarkdownTable {
        guard alignments.indices.contains(sort.column) else { return self }
        var copy = self
        let keyed = rows.enumerated().map { index, row in
            (index: index, row: row, key: Self.key(Self.plain(row[sort.column])))
        }
        copy.rows = keyed.sorted { a, b in
            switch (a.key, b.key) {
            case (.empty, .empty): return a.index < b.index
            case (.empty, _): return false
            case (_, .empty): return true
            default:
                let order = Self.compare(a.key, b.key)
                if order == .orderedSame { return a.index < b.index }
                return sort.ascending ? order == .orderedAscending : order == .orderedDescending
            }
        }.map(\.row)
        return copy
    }

    private enum Key {
        case empty
        case number(Double)
        case words(String)
    }

    private static func key(_ text: String) -> Key {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty || text == "—" || text == "-" { return .empty }
        return number(in: text).map(Key.number) ?? .words(text)
    }

    private static func compare(_ a: Key, _ b: Key) -> ComparisonResult {
        switch (a, b) {
        case (.number(let x), .number(let y)): x < y ? .orderedAscending : x > y ? .orderedDescending : .orderedSame
        case (.number, .words): .orderedAscending
        case (.words, .number): .orderedDescending
        case (.words(let x), .words(let y)): x.localizedStandardCompare(y)
        default: .orderedSame
        }
    }

    /// The number a cell starts with, past a currency sign or "~": "−3.5%", "$1,200", "~40 ms".
    static func number(in text: String) -> Double? {
        var rest = Substring(text)
        while let first = rest.first, "~≈<>$€£¥ ".contains(first) { rest = rest.dropFirst() }
        var digits = ""
        if let first = rest.first, first == "-" || first == "−" || first == "+" {
            if first != "+" { digits = "-" }
            rest = rest.dropFirst()
        }
        while let first = rest.first, first == "$" || first == "€" || first == "£" { rest = rest.dropFirst() }
        for char in rest {
            if char.isASCII, char.isNumber || char == "." {
                digits.append(char)
            } else if char == "," {
                continue
            } else {
                break
            }
        }
        guard digits.contains(where: \.isNumber) else { return nil }
        return Double(digits)
    }

    // MARK: - Copying

    /// The table as Markdown, alignment and inline styling kept.
    var markdown: String {
        let header = "| " + self.header.map(Self.markdownCell).joined(separator: " | ") + " |"
        let rule =
            "| "
            + alignments.map { alignment in
                switch alignment {
                case .leading: "---"
                case .center: ":---:"
                case .trailing: "---:"
                }
            }.joined(separator: " | ") + " |"
        let body = rows.map { "| " + $0.map(Self.markdownCell).joined(separator: " | ") + " |" }
        return ([header, rule] + body).joined(separator: "\n")
    }

    /// The table as CSV, header first, quoted where a cell needs it (RFC 4180).
    var csv: String {
        ([header] + rows).map { row in
            row.map { cell in
                let text = Self.plain(cell)
                guard text.contains(where: { ",\"\n\r".contains($0) }) else { return text }
                return "\"" + text.replacingOccurrences(of: "\"", with: "\"\"") + "\""
            }.joined(separator: ",")
        }.joined(separator: "\n")
    }

    static func plain(_ cell: AttributedString) -> String { String(cell.characters) }

    private static func markdownCell(_ cell: AttributedString) -> String {
        var text = ""
        for run in cell.runs {
            var piece = String(cell[run.range].characters).replacingOccurrences(of: "|", with: "\\|")
                .replacingOccurrences(of: "\n", with: " ")
            let inline = run.inlinePresentationIntent ?? []
            if inline.contains(.code) {
                piece = "`\(piece)`"
            } else {
                if inline.contains(.stronglyEmphasized) { piece = "**\(piece)**" }
                if inline.contains(.emphasized) { piece = "*\(piece)*" }
                if inline.contains(.strikethrough) { piece = "~~\(piece)~~" }
            }
            if let link = run.link { piece = "[\(piece)](\(link.absoluteString))" }
            text += piece
        }
        return text
    }
}

extension MarkdownTable {
    /// As shown: sorted when it is.
    func shown(sortedBy sort: TableSort?) -> MarkdownTable {
        guard let sort else { return self }
        return sorted(by: sort)
    }

    /// The table as tab-separated text, header first: what a spreadsheet takes from a paste as
    /// rows and columns. A cell holding a quote mark, a tab or a line break is quoted, its quote
    /// marks doubled, as spreadsheets write and read it.
    var tsv: String {
        ([header] + rows).map { row in
            row.map { cell in
                let text = Self.plain(cell)
                guard text.contains(where: { "\"\t\n\r".contains($0) }) else { return text }
                return "\"" + text.replacingOccurrences(of: "\"", with: "\"\"") + "\""
            }.joined(separator: "\t")
        }.joined(separator: "\n")
    }

    /// The table as an HTML table, header in `th`, links kept: what Notes, Numbers, Pages and Mail
    /// paste as a table.
    var html: String {
        func row(_ cells: [AttributedString], tag: String) -> String {
            "<tr>"
                + cells.enumerated().map { column, cell in
                    let align =
                        switch alignments[column] {
                        case .leading: ""
                        case .center: " style=\"text-align:center\""
                        case .trailing: " style=\"text-align:right\""
                        }
                    return "<\(tag)\(align)>\(Self.htmlCell(cell))</\(tag)>"
                }.joined() + "</tr>"
        }
        return "<meta charset=\"utf-8\"><table><thead>" + row(header, tag: "th") + "</thead><tbody>"
            + rows.map { row($0, tag: "td") }.joined() + "</tbody></table>"
    }

    private static func htmlCell(_ cell: AttributedString) -> String {
        var html = ""
        for run in cell.runs {
            var piece = escaped(String(cell[run.range].characters))
            let inline = run.inlinePresentationIntent ?? []
            if inline.contains(.code) { piece = "<code>\(piece)</code>" }
            if inline.contains(.stronglyEmphasized) { piece = "<b>\(piece)</b>" }
            if inline.contains(.emphasized) { piece = "<i>\(piece)</i>" }
            if inline.contains(.strikethrough) { piece = "<s>\(piece)</s>" }
            if let link = run.link { piece = "<a href=\"\(escaped(link.absoluteString))\">\(piece)</a>" }
            html += piece
        }
        return html
    }

    private static func escaped(_ text: String) -> String {
        text.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;").replacingOccurrences(of: "\"", with: "&quot;")
    }
}

extension TableSort {
    /// A click on `column`'s header: sorts by it ascending, then descending, then back to the
    /// Bot's order. A click on another column starts that one ascending.
    static func next(after sort: TableSort?, column: Int) -> TableSort? {
        guard let sort, sort.column == column else { return TableSort(column: column, ascending: true) }
        return sort.ascending ? TableSort(column: column, ascending: false) : nil
    }
}

/// The forms Copy Table puts on the pasteboard at once: a spreadsheet or Notes takes the HTML or
/// the tab-separated text and gets a table; a plain text field takes the Markdown.
enum TableClipboard {
    enum Form: Equatable { case html, tabSeparated, markdown }

    /// What goes on the pasteboard, by form, in the order a pasting app is offered them.
    static func forms(of table: MarkdownTable) -> [(Form, String)] {
        [(.html, table.html), (.tabSeparated, table.tsv), (.markdown, table.markdown)]
    }

    #if canImport(AppKit)
        static let tabSeparatedType = NSPasteboard.PasteboardType("public.utf8-tab-separated-values-text")

        /// Writes `table` to `pasteboard` in every form.
        static func copy(_ table: MarkdownTable, to pasteboard: NSPasteboard = .general) {
            let forms = Dictionary(uniqueKeysWithValues: forms(of: table))
            pasteboard.clearContents()
            pasteboard.declareTypes([.html, tabSeparatedType, .string], owner: nil)
            pasteboard.setString(forms[.html] ?? "", forType: .html)
            pasteboard.setString(forms[.tabSeparated] ?? "", forType: tabSeparatedType)
            pasteboard.setString(forms[.markdown] ?? "", forType: .string)
        }
    #else
        static let tabSeparatedType = "public.utf8-tab-separated-values-text"

        static func copy(_ table: MarkdownTable, to pasteboard: UIPasteboard = .general) {
            let forms = Dictionary(uniqueKeysWithValues: forms(of: table))
            pasteboard.items = [
                [
                    "public.html": forms[.html] ?? "", tabSeparatedType: forms[.tabSeparated] ?? "",
                    "public.utf8-plain-text": forms[.markdown] ?? "",
                ]
            ]
        }
    #endif
}
