import Foundation
import Testing

@testable import UsualUI

struct MathTextTests {
    @Test func pricesAreNotMaths() {
        #expect(MathText.spans(in: "It costs $5 and $10, or ~$6 a month.").isEmpty)
        #expect(MathText.spans(in: "Between $5/$6 a seat").isEmpty)
    }

    @Test func inlineFormulasAreFound() {
        let spans = MathText.spans(in: #"where $r_i(d)$ is a rank and \(k\) a constant"#)
        #expect(spans.map(\.tex) == ["r_i(d)", "k"])
        #expect(spans.allSatisfy { !$0.display })
    }

    @Test func codeSpansAndEscapedDollarsAreLeftAlone() {
        #expect(MathText.spans(in: "Run `echo $HOME$` and pay \\$5$").isEmpty)
    }

    @Test func aDisplayFormulaIsABlockOfItsOwn() {
        let blocks = MarkdownBlock.parse("Score:\n\n$$\n\\frac{1}{k + r}\n$$\n\nThat's all.")
        #expect(blocks.count == 3)
        #expect(blocks[1] == .math(MathSource(text: "\\frac{1}{k + r}", display: true)))
        #expect(MarkdownBlock.parse("$$x^2$$") == [.math(MathSource(text: "x^2", display: true))])
    }

    @Test func anUnclosedDisplayFormulaStaysText() {
        let blocks = MarkdownBlock.parse("$$ is what we call it\nand that's that")
        #expect(blocks.allSatisfy { if case .math = $0 { false } else { true } })
    }

    @Test func aLineThatGoesOnAfterAFormulaIsProse() {
        let blocks = MarkdownBlock.parse("$$x$$ is the score.\nMore.\n$$")
        #expect(blocks.allSatisfy { if case .math(let math) = $0 { !math.display } else { true } })
    }

    @Test func linesAfterAnUnclosedFormulaStillWork() {
        let blocks = MarkdownBlock.parse("$$\nx^2\nMEDIA:/home/h/chart.png")
        #expect(blocks.last == .media(path: "/home/h/chart.png"))
    }

    @Test func aFormulaInAListItemsParagraphKeepsTheListWhole() {
        let blocks = MarkdownBlock.parse("1. Step\n\n   We set $k=60$.\n\n2. Next")
        #expect(blocks.allSatisfy { if case .math = $0 { false } else { true } })
    }

    @Test func onlyTheParagraphWithAFormulaIsTypeset() {
        let blocks = MarkdownBlock.parse("First, plain.\n\nWith $k = 60$, it's **fine**.\n\n- a list with $x$")
        #expect(blocks.count == 3)
        #expect(blocks[1] == .math(MathSource(text: "With $k = 60$, it's **fine**.", display: false)))
        if case .listItem = blocks[2] {} else { Issue.record("The list item stays a list item") }
    }

    @Test func aParagraphsHTMLKeepsStylingAndMarksTheFormula() {
        let html = MathText.html(paragraph: "With $a_1*b*$, see **[this](https://hermes.example.com)**, 1 < 2")
        #expect(html.contains(#"<span class="m" data-d="0">a_1*b*</span>"#))
        #expect(html.contains(#"<a href="https://hermes.example.com">"#))
        #expect(html.contains("1 &lt; 2"))
    }

    @Test func theAgentsSourceCantEndThePagesScript() {
        #expect(!RenderedPage.js("</script><script>alert(1)</script>").contains("</script>"))
    }

    @Test func thePageReportsItsHeightOrAFailure() {
        let drawn: [String: Any] = ["state": "rendered", "height": 120.4]
        let nothing: [String: Any] = ["state": "rendered", "height": -1]
        #expect(RenderedPage.report(from: drawn) == .rendered(height: 121))
        #expect(RenderedPage.report(from: ["state": "failed"]) == .failed)
        #expect(RenderedPage.report(from: nothing) == nil)
    }
}

struct JSONTreeTests {
    @Test func keysKeepTheirOrder() {
        let node = JSONNode.parse(#"{"z": 1, "a": [true, null, "x\"y"], "m": {}}"#)
        guard case .object(let pairs) = node else {
            Issue.record("Not an object")
            return
        }
        #expect(pairs.map(\.key) == ["z", "a", "m"])
        #expect(pairs[1].value == .array([.bool(true), .null, .string("x\"y")]))
        #expect(pairs[1].value.summary == "[3 items]")
    }

    @Test func notJSONIsNoTree() {
        #expect(JSONNode.parse("{\"a\": 1,}") == nil)
        #expect(JSONNode.parse("{\"a\": 1} trailing") == nil)
        #expect(JSONNode.parse("") == nil)
    }
}

struct TableToolTests {
    private func table(_ rows: [[String]]) -> MarkdownTable {
        var table = MarkdownTable([.init(alignment: .left), .init(alignment: .right)])
        table.add(AttributedString("Name"), row: nil, newRow: false, column: 0)
        table.add(AttributedString("Cost"), row: nil, newRow: false, column: 1)
        for (index, row) in rows.enumerated() {
            for (column, cell) in row.enumerated() {
                table.add(AttributedString(cell), row: index, newRow: column == 0, column: column)
            }
        }
        return table
    }

    private func names(_ table: MarkdownTable) -> [String] { table.rows.map { String($0[0].characters) } }

    @Test func numbersSortAsNumbersAndEmptyCellsGoLast() {
        let prices = table([
            ["Qdrant", "~$40 a month"], ["pgvector", ""], ["Turbopuffer", "~$6 a month"], ["Big", "1,200"],
        ])
        let up = prices.sorted(by: TableSort(column: 1, ascending: true))
        let down = prices.sorted(by: TableSort(column: 1, ascending: false))
        #expect(names(up) == ["Turbopuffer", "Qdrant", "Big", "pgvector"])
        #expect(names(down) == ["Big", "Qdrant", "Turbopuffer", "pgvector"])
    }

    @Test func wordsSortTheWayFinderDoes() {
        let rows = table([["item 10", "1"], ["item 2", "2"], ["Apple", "3"]])
        #expect(names(rows.sorted(by: TableSort(column: 0, ascending: true))) == ["Apple", "item 2", "item 10"])
    }

    @Test func copiesAsMarkdownAndCSV() {
        let rows = table([["a, b", "say \"hi\""], ["c|d", "2"]])
        #expect(rows.markdown == "| Name | Cost |\n| --- | ---: |\n| a, b | say \"hi\" |\n| c\\|d | 2 |")
        #expect(rows.csv == "Name,Cost\n\"a, b\",\"say \"\"hi\"\"\"\nc|d,2")
    }

    @Test func aCellsNumberIsFoundPastItsSigns() {
        #expect(MarkdownTable.number(in: "−3.5%") == -3.5)
        #expect(MarkdownTable.number(in: "$1,200.50") == 1200.5)
        #expect(MarkdownTable.number(in: "nothing extra") == nil)
    }
}
