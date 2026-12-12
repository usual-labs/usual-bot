import Foundation
import SwiftUI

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

/// A reply's table with what you can do to it: sort by a column, open it at full size, copy it
/// as Markdown or CSV. The tools sit in a row under it.
struct ReplyTable: View {
    let table: MarkdownTable
    let styled: (AttributedString, Font.Weight) -> AttributedString
    @State private var sort: TableSort?
    @State private var showsFull = false

    private var shown: MarkdownTable { table.shown(sortedBy: sort) }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            MarkdownTableView(table: shown, sort: sort, styled: styled)
            HStack(spacing: 16) {
                Spacer()
                TableActions(table: table, sort: $sort)
                Button {
                    showsFull = true
                } label: {
                    Label("Open Full Size", systemImage: "arrow.up.left.and.arrow.down.right")
                }
                .macTip("Open Full Size", hint: false)
            }
            .labelStyle(.iconOnly)
            .buttonStyle(.clickable)
            .menuStyle(.button)
            .menuIndicator(.hidden)
            .scaledFont(size: 12, weight: .medium)
            .foregroundStyle(Theme.secondaryInk)
            .zoomedFrame(minHeight: 28)
        }
        .sheet(isPresented: $showsFull) {
            FullTable(table: table, sort: $sort, styled: styled)
        }
    }
}

/// Sort and Copy, as menus: under a reply's table and in the full-size one's toolbar.
private struct TableActions: View {
    let table: MarkdownTable
    @Binding var sort: TableSort?

    var body: some View {
        Menu {
            ForEach(table.header.indices, id: \.self) { column in
                let name = MarkdownTable.plain(table.header[column])
                let current = sort?.column == column ? sort : nil
                Button {
                    sort = TableSort(column: column, ascending: !(current?.ascending ?? false))
                } label: {
                    if let current {
                        Label(
                            name.isEmpty ? String(localized: "Column \(column + 1)") : name,
                            systemImage: current.ascending ? "chevron.up" : "chevron.down")
                    } else {
                        Text(name.isEmpty ? String(localized: "Column \(column + 1)") : name)
                    }
                }
            }
            if sort != nil {
                Divider()
                Button("Original Order") { sort = nil }
            }
        } label: {
            Label("Sort", systemImage: "arrow.up.arrow.down")
        }
        .macTip("Sort", hint: false)
        Menu {
            Button("Copy as Markdown") { Clipboard.copy(table.shown(sortedBy: sort).markdown) }
            Button("Copy as CSV") { Clipboard.copy(table.shown(sortedBy: sort).csv) }
        } label: {
            Label("Copy Table", systemImage: "doc.on.doc")
        }
        .macTip("Copy Table", hint: false)
    }
}

extension MarkdownTable {
    /// As shown: sorted when it is.
    func shown(sortedBy sort: TableSort?) -> MarkdownTable {
        guard let sort else { return self }
        return sorted(by: sort)
    }
}

/// A wide table at full size: it scrolls both ways, every column at its own width.
private struct FullTable: View {
    let table: MarkdownTable
    @Binding var sort: TableSort?
    let styled: (AttributedString, Font.Weight) -> AttributedString
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView([.horizontal, .vertical]) {
                MarkdownTableView(table: table.shown(sortedBy: sort), sort: sort, styled: styled, fullSize: true)
                    .padding(20)
            }
            .navigationTitle(Text("Table"))
            #if os(iOS)
                .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
                ToolbarItemGroup(placement: .primaryAction) {
                    TableActions(table: table, sort: $sort)
                }
            }
        }
        #if os(macOS)
            .frame(minWidth: 560, idealWidth: 820, minHeight: 360, idealHeight: 560)
        #endif
    }
}
