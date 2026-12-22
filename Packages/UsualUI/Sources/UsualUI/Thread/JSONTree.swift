import SwiftUI

/// JSON as a tree, keys in the order written: `JSONSerialization` loses it, and a reply's JSON
/// reads in the order the Bot wrote it.
indirect enum JSONNode: Equatable {
    case object([(key: String, value: JSONNode)])
    case array([JSONNode])
    case string(String)
    case number(String)
    case bool(Bool)
    case null

    static func == (lhs: JSONNode, rhs: JSONNode) -> Bool {
        switch (lhs, rhs) {
        case (.object(let a), .object(let b)):
            a.count == b.count && zip(a, b).allSatisfy { $0.key == $1.key && $0.value == $1.value }
        case (.array(let a), .array(let b)): a == b
        case (.string(let a), .string(let b)), (.number(let a), .number(let b)): a == b
        case (.bool(let a), .bool(let b)): a == b
        case (.null, .null): true
        default: false
        }
    }

    /// Bigger than this, a block stays code: a tree of it would be slower to draw than to read.
    static let sizeLimit = 200_000

    /// `parse`, remembered: a code block's view is made again on every change to its chat.
    @MainActor static func tree(of text: String) -> JSONNode? {
        if let known = parsed.value(text) { return known }
        let tree = parse(text)
        parsed.keep(tree, for: text)
        return tree
    }

    @MainActor private static var parsed = RecentCache<String, JSONNode?>(limit: 50)
    @MainActor static var cacheSize: Int { parsed.sizes.newer + parsed.sizes.older }

    /// `text` as a tree; `nil` unless it's one whole JSON value.
    static func parse(_ text: String) -> JSONNode? {
        guard text.utf8.count <= sizeLimit else { return nil }
        var reader = Reader(Array(text.utf8))
        guard let node = reader.value(depth: 0) else { return nil }
        reader.skipSpace()
        return reader.atEnd ? node : nil
    }

    var isContainer: Bool {
        switch self {
        case .object, .array: true
        default: false
        }
    }

    /// The node's children, keyed by name or index.
    var children: [(label: String, node: JSONNode)] {
        switch self {
        case .object(let pairs): pairs.map { ($0.key, $0.value) }
        case .array(let items): items.enumerated().map { ("\($0.offset)", $0.element) }
        default: []
        }
    }

    /// What an open container's row shows: its opening bracket, its contents under it.
    var opener: String {
        switch self {
        case .object: "{"
        case .array: "["
        default: summary
        }
    }

    /// What a row shows after its key: a value, or what a closed container holds.
    var summary: String {
        switch self {
        case .object(let pairs): pairs.count == 1 ? "{1 key}" : "{\(pairs.count) keys}"
        case .array(let items): items.count == 1 ? "[1 item]" : "[\(items.count) items]"
        case .string(let text): "\"\(text)\""
        case .number(let text): text
        case .bool(let value): value ? "true" : "false"
        case .null: "null"
        }
    }

    private struct Reader {
        let bytes: [UInt8]
        var at = 0

        init(_ bytes: [UInt8]) { self.bytes = bytes }

        var atEnd: Bool { at >= bytes.count }

        mutating func skipSpace() {
            while at < bytes.count, [0x20, 0x09, 0x0A, 0x0D].contains(bytes[at]) { at += 1 }
        }

        mutating func value(depth: Int) -> JSONNode? {
            guard depth < 64 else { return nil }
            skipSpace()
            guard at < bytes.count else { return nil }
            switch bytes[at] {
            case UInt8(ascii: "{"):
                at += 1
                var pairs: [(key: String, value: JSONNode)] = []
                skipSpace()
                if at < bytes.count, bytes[at] == UInt8(ascii: "}") {
                    at += 1
                    return .object(pairs)
                }
                while true {
                    skipSpace()
                    guard let key = string() else { return nil }
                    skipSpace()
                    guard at < bytes.count, bytes[at] == UInt8(ascii: ":") else { return nil }
                    at += 1
                    guard let value = value(depth: depth + 1) else { return nil }
                    pairs.append((key, value))
                    skipSpace()
                    guard at < bytes.count else { return nil }
                    if bytes[at] == UInt8(ascii: ",") {
                        at += 1
                    } else if bytes[at] == UInt8(ascii: "}") {
                        at += 1
                        return .object(pairs)
                    } else {
                        return nil
                    }
                }
            case UInt8(ascii: "["):
                at += 1
                var items: [JSONNode] = []
                skipSpace()
                if at < bytes.count, bytes[at] == UInt8(ascii: "]") {
                    at += 1
                    return .array(items)
                }
                while true {
                    guard let item = value(depth: depth + 1) else { return nil }
                    items.append(item)
                    skipSpace()
                    guard at < bytes.count else { return nil }
                    if bytes[at] == UInt8(ascii: ",") {
                        at += 1
                    } else if bytes[at] == UInt8(ascii: "]") {
                        at += 1
                        return .array(items)
                    } else {
                        return nil
                    }
                }
            case UInt8(ascii: "\""):
                return string().map(JSONNode.string)
            case UInt8(ascii: "t"): return word("true", .bool(true))
            case UInt8(ascii: "f"): return word("false", .bool(false))
            case UInt8(ascii: "n"): return word("null", .null)
            default:
                return number()
            }
        }

        private mutating func word(_ word: String, _ node: JSONNode) -> JSONNode? {
            let expected = Array(word.utf8)
            guard at + expected.count <= bytes.count, Array(bytes[at..<(at + expected.count)]) == expected else {
                return nil
            }
            at += expected.count
            return node
        }

        private mutating func number() -> JSONNode? {
            let start = at
            while at < bytes.count, "+-0123456789.eE".utf8.contains(bytes[at]) { at += 1 }
            guard at > start, let text = String(bytes: bytes[start..<at], encoding: .utf8), Double(text) != nil else {
                return nil
            }
            return .number(text)
        }

        /// A string, its escapes decoded by `JSONSerialization`, which knows them all.
        mutating func string() -> String? {
            guard at < bytes.count, bytes[at] == UInt8(ascii: "\"") else { return nil }
            let start = at
            at += 1
            while at < bytes.count, bytes[at] != UInt8(ascii: "\"") {
                at += bytes[at] == UInt8(ascii: "\\") ? 2 : 1
            }
            guard at < bytes.count else { return nil }
            at += 1
            let literal = Data(bytes[start..<at])
            return (try? JSONSerialization.jsonObject(with: literal, options: .fragmentsAllowed)) as? String
        }
    }
}

/// A JSON code block as a tree: a row per key or item, containers opening and closing with a
/// tap. Starts with the top two levels open.
struct JSONTreeView: View {
    let root: JSONNode
    @State private var open: Set<String>
    @Environment(\.messageTextSize) private var messageSize

    init(root: JSONNode) {
        self.root = root
        var open: Set<String> = ["$"]
        for (index, child) in root.children.enumerated() where child.node.isContainer { open.insert("$/\(index)") }
        _open = State(initialValue: open)
    }

    private struct Row: Identifiable {
        let id: String
        let label: String?
        let node: JSONNode
        let depth: Int
    }

    /// The rows showing: each open container's children under it. A row's ID is its index path,
    /// which keys can't make collide ("a/b", a key written twice).
    private var rows: [Row] {
        var rows: [Row] = []
        func add(_ label: String?, _ node: JSONNode, path: String, depth: Int) {
            rows.append(Row(id: path, label: label, node: node, depth: depth))
            guard open.contains(path) else { return }
            for (index, child) in node.children.enumerated() {
                add(child.label, child.node, path: path + "/\(index)", depth: depth + 1)
            }
        }
        add(nil, root, path: "$", depth: 0)
        return rows
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            ForEach(rows) { row in
                rowView(row)
            }
        }
        .scaledFont(size: 13 + messageSize - Theme.messageSize, design: .monospaced)
        .padding(.horizontal, 12)
        .padding(.bottom, 12)
    }

    @ViewBuilder private func rowView(_ row: Row) -> some View {
        let isOpen = open.contains(row.id)
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            Image(systemName: "chevron.right")
                .scaledFont(size: 9, weight: .semibold)
                .rotationEffect(.degrees(isOpen ? 90 : 0))
                .foregroundStyle(Theme.secondaryInk)
                .opacity(row.node.isContainer ? 1 : 0)
                .frame(width: 12)
                .accessibilityHidden(true)
            if let label = row.label {
                Text(verbatim: "\(label):").foregroundStyle(Theme.secondaryInk)
            }
            Text(verbatim: isOpen ? row.node.opener : row.node.summary)
                .foregroundStyle(Theme.ink)
                .lineLimit(row.node.isContainer ? 1 : 4)
        }
        .padding(.leading, CGFloat(row.depth) * 14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
        .onTapGesture { if row.node.isContainer { toggle(row.id) } }
        .accessibilityElement(children: .combine)
        .accessibilityValue(!row.node.isContainer ? Text(verbatim: "") : isOpen ? Text("Open") : Text("Closed"))
        .accessibilityAddTraits(row.node.isContainer ? .isButton : [])
        .accessibilityAction { if row.node.isContainer { toggle(row.id) } }
    }

    private func toggle(_ path: String) {
        if open.contains(path) { open.remove(path) } else { open.insert(path) }
    }
}
