import '../src/phone/globals'
import { markFound } from '../src/chat/found'

describe('Find’s phrase in a reply', () => {
  it('is marked in paragraphs, headings and lists, whatever its case', () => {
    expect(markFound('# Disk use\n\nThe disk is full.\n- a Disk\n- [ ] disks', 'disk')).toBe('# ==Disk== use\n\nThe ==disk== is full.\n- a ==Disk==\n- [ ] ==disk==s')
  })

  it('is marked on each side of bold words and a line break, never across them', () => {
    expect(markFound('It has **free space** left', 'free space left')).toBe('It has **==free space==** ==left==')
    expect(markFound('one two\nthree four', 'two three')).toBe('one ==two\nthree== four')
    expect(markFound('> one two\n> three', 'two three')).toBe('> one ==two==\n> ==three=='.replace('==\n> ==', '\n> '))
  })

  it('takes a link and code whole', () => {
    expect(markFound('See [the docs](https://a.example/x), `df -h` and https://b.example/disk.', 'docs')).toBe('See ==[the docs](https://a.example/x)==, `df -h` and https://b.example/disk.')
    expect(markFound('Run `df -h` now', 'df')).toBe('Run ==`df -h`== now')
    expect(markFound('At https://b.example/disk.', 'disk')).toBe('At ==https://b.example/disk==.')
  })

  it('isn’t looked for where Find doesn’t: from one item into the next, in a formula, or in code of its own', () => {
    expect(markFound('- one\n- two', 'one two')).toBe('- one\n- two')
    expect(markFound('one\n\ntwo', 'one two')).toBe('one\n\ntwo')
    expect(markFound('```\ndisk\n```\n$disk$ and\n$$\ndisk\n$$', 'disk')).toBe('```\ndisk\n```\n$disk$ and\n$$\ndisk\n$$')
  })

  it('leaves no two marks touching', () => {
    expect(markFound('haha', 'ha')).toBe('==haha==')
    expect(markFound('a & b, a &amp; b', 'a & b')).toBe('==a & b==, ==a== ==&amp;== ==b==')
  })
})
