/** A file's size as a file browser says it. */
export function fileSizeWords(bytes: number): string {
  if (bytes < 1000) return bytes === 1 ? '1 byte' : `${bytes} bytes`
  const [size, unit] = bytes < 1e6 ? [bytes / 1e3, 'KB'] : bytes < 1e9 ? [bytes / 1e6, 'MB'] : [bytes / 1e9, 'GB']
  const shown = size < 10 && unit !== 'KB' ? size.toFixed(1).replace(/\.0$/, '') : String(Math.round(size))
  return `${shown} ${unit}`
}
