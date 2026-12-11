/**
 * Port of UsualUITests/ThreadViewTests.swift's `MarkdownBlockTests` and WidgetTests.swift's parsing
 * (src/features/thread/markdownBlocks.ts). The web keeps Markdown whole for Streamdown, so these
 * check where files and widgets split a reply, the paths its words name, and its line breaks.
 */
import { describe, expect, it } from 'vitest'
import { filePaths, keepingLineBreaks, namedFiles, parseBlocks } from '@/features/thread/markdownBlocks'

function kinds(markdown: string): string[] {
  return parseBlocks(markdown).map((block) => {
    if (block.kind === 'markdown') return `md:${block.text}`
    if (block.kind === 'media') return `${block.voice ? 'voice' : 'media'}:${block.path}`
    return `widget:${block.directive.file}${block.directive.height ? `@${block.directive.height}` : ''}`
  })
}

describe('parseBlocks', () => {
  it('turns MEDIA lines into files between the words', () => {
    const reply = "Here's the chart.\nMEDIA:/home/h/.hermes/profiles/ops/cache/cpu.png\n  MEDIA:`/home/h/reports/Q3 summary.pdf`\nAnything else?"
    expect(kinds(reply)).toEqual(["md:Here's the chart.", 'media:/home/h/.hermes/profiles/ops/cache/cpu.png', 'media:/home/h/reports/Q3 summary.pdf', 'md:Anything else?'])
  })

  it('hides delivery markers and makes the audio a voice message', () => {
    const reply = 'Here you go.\n[[audio_as_voice]]\nMEDIA:/home/h/.hermes/cache/audio/tts_20261102_071502_118204.ogg'
    expect(kinds(reply)).toEqual(['md:Here you go.', 'voice:/home/h/.hermes/cache/audio/tts_20261102_071502_118204.ogg'])
    expect(kinds('[[as_document]]\nMEDIA:/tmp/a.mp3')).toEqual(['media:/tmp/a.mp3'])
    expect(kinds('```\n[[audio_as_voice]]\n```')).toEqual(['md:```\n[[audio_as_voice]]\n```'])
  })

  it('shows a line that is only an image’s or a document’s path as the file', () => {
    expect(kinds('Cartoon version saved to:\n\n/home/armin/.hermes/cache/generated/images/openai_gpt-image_20261024_002430.png')).toEqual([
      'md:Cartoon version saved to:\n',
      'media:/home/armin/.hermes/cache/generated/images/openai_gpt-image_20261024_002430.png'
    ])
    expect(kinds('Done:\n\n/home/h/out/Report.PDF')).toEqual(['md:Done:\n', 'media:/home/h/out/Report.PDF'])
  })

  it('leaves MEDIA lines and previews inside code as code', () => {
    expect(kinds('```\nMEDIA:/tmp/example.png\n```')).toEqual(['md:```\nMEDIA:/tmp/example.png\n```'])
    expect(kinds('```\n::preview{file="disk.html"}\n```')).toEqual(['md:```\n::preview{file="disk.html"}\n```'])
  })

  it('makes a preview line a widget between its words, and a preview of a file that isn’t a page the file', () => {
    expect(kinds('Disk use on db-1:\n::preview{file="disk.html" height="320"}\nTap a folder for its files.')).toEqual(['md:Disk use on db-1:', 'widget:disk.html@320', 'md:Tap a folder for its files.'])
    expect(kinds('::preview{file="/tmp/chart.png"}')).toEqual(['media:/tmp/chart.png'])
  })

  it('reads carriage returns as line breaks', () => {
    expect(kinds('a\r\nb\r\n\r\nc')).toEqual(['md:a  \nb\n\nc'])
  })
})

describe('the paths a reply names', () => {
  it('finds absolute paths to images and documents in its words, each once', () => {
    expect(namedFiles('Saved it as `/tmp/out/chart.PNG`, and the notes in /tmp/out/notes.md.')).toEqual(['/tmp/out/notes.md'])
    expect(filePaths('Saved it as /tmp/out/chart.PNG, and /tmp/out/chart.PNG again')).toEqual(['/tmp/out/chart.PNG'])
    expect(namedFiles('- Draft: /home/h/drafts/post.markdown')).toEqual(['/home/h/drafts/post.markdown'])
  })

  it('leaves out web addresses, home-relative and relative paths, and other extensions', () => {
    expect(namedFiles('See https://example.com/a/b.png and ~/x.png')).toEqual([])
    expect(namedFiles('See docs/plan.md, https://example.com/a.pdf and /tmp/notes.mdx')).toEqual([])
  })

  it('leaves out code and the addresses of links and pictures, which show themselves', () => {
    expect(namedFiles('```\ncat /tmp/a.png\n```\nand [the plan](/home/h/plan.md)')).toEqual([])
  })
})

describe('keepingLineBreaks', () => {
  const kept = (text: string) => keepingLineBreaks(text.split('\n'))

  // Bots write a line per item and expect it to show that way, as the gateway's other platforms do.
  it('keeps single line breaks with CommonMark’s hard break', () => {
    expect(kept('Mercury: The smallest planet.\nVenus: The hottest planet.\nEarth: Home.')).toBe('Mercury: The smallest planet.  \nVenus: The hottest planet.  \nEarth: Home.')
    expect(kept('One.\nTwo.\n\nThree.')).toBe('One.  \nTwo.\n\nThree.')
  })

  it('leaves fenced and indented code alone, in quotes too', () => {
    expect(kept('Run:\n```sh\nmake\nmake test\n```\nDone.')).toBe('Run:  \n```sh\nmake\nmake test\n```\nDone.')
    expect(kept('Run:\n\n    make\n    make test')).toBe('Run:\n\n    make\n    make test')
    expect(kept('> ```\n> a\n> b\n> ```')).toBe('> ```\n> a\n> b\n> ```')
    // A reply still being written may not have closed its fence yet.
    expect(kept('```\na\nb')).toBe('```\na\nb')
  })

  it('takes trailing spaces off, and leaves a line already ending in a hard break', () => {
    expect(kept('a \nb   \nc\t\nd')).toBe('a  \nb  \nc  \nd')
    expect(kept('a\\\nb')).toBe('a\\\nb')
    expect(kept('a\\\\\nb')).toBe('a\\\\  \nb')
  })
})
