/** What a room says about files. */

/** A file's size as a file browser says it. */
export function fileSizeWords(bytes: number): string {
  if (bytes < 1000) return bytes === 1 ? '1 byte' : `${bytes} bytes`
  const [size, unit] = bytes < 1e6 ? [bytes / 1e3, 'KB'] : bytes < 1e9 ? [bytes / 1e6, 'MB'] : [bytes / 1e9, 'GB']
  const shown = size < 10 && unit !== 'KB' ? size.toFixed(1).replace(/\.0$/, '') : String(Math.round(size))
  return `${shown} ${unit}`
}

/** What a message you're sending carries, beside it until the room has it. */
export function sendingFilesWords(files: readonly string[]): string {
  return files.length === 1 ? `Sending ${files[0]}…` : `Sending ${files.length} files…`
}
