/**
 * Port of HermesKit/Stores/Demo+Backups.swift: the demo's backup, a real `.tar.gz` holding only a
 * made-up SOUL.md, made in memory, so the file you save opens like Hermes's. Nothing is written but
 * where the browser saves it.
 */

export function demoBackupArchive(profile: string, name: string): Uint8Array<ArrayBuffer> {
  const soul = new TextEncoder().encode(`# ${name}\n\nA made-up Bot from Usual Bot’s demo. Restoring this file makes a new one.\n`)
  const padding = (512 - (soul.length % 512)) % 512
  return gzip(concat([header(`${profile}/`, 0, true), header(`${profile}/SOUL.md`, soul.length, false), soul, new Uint8Array(padding), new Uint8Array(1024)]))
}

/** A ustar header: name, mode, owner, size, time and type, then its checksum. */
function header(path: string, size: number, isFolder: boolean): Uint8Array {
  const block = new Uint8Array(512)
  const put = (text: string, offset: number) => block.set(new TextEncoder().encode(text), offset)
  put(path.slice(0, 99), 0)
  put(isFolder ? '0000755' : '0000644', 100)
  put('0000000', 108)
  put('0000000', 116)
  put(size.toString(8).padStart(11, '0'), 124)
  put((1_765_238_400).toString(8).padStart(11, '0'), 136)
  put('        ', 148)
  put(isFolder ? '5' : '0', 156)
  put('ustar', 257)
  put('00', 263)
  const sum = block.reduce((total, byte) => total + byte, 0)
  put(sum.toString(8).padStart(6, '0'), 148)
  block[154] = 0
  block[155] = 0x20
  return block
}

/** Gzip with stored (uncompressed) deflate blocks: valid, and needs no compressor. */
export function gzip(data: Uint8Array): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [new Uint8Array([0x1f, 0x8b, 0x08, 0, 0, 0, 0, 0, 0, 0xff])]
  let start = 0
  do {
    const end = Math.min(start + 65_535, data.length)
    const length = end - start
    parts.push(new Uint8Array([end === data.length ? 1 : 0, length & 0xff, length >> 8, ~length & 0xff, (~length >> 8) & 0xff]), data.subarray(start, end))
    start = end
  } while (start < data.length)
  parts.push(littleEndian32(crc32(data)), littleEndian32(data.length >>> 0))
  return concat(parts)
}

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffff_ffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb8_8320 : crc >>> 1
  }
  return ~crc >>> 0
}

function littleEndian32(value: number): Uint8Array {
  return new Uint8Array([value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff])
}

function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}
