/** What the photo picker (Desktop/helper's `Photos.swift`) says, a line at a time. */
export interface PhotoLine {
  coming?: number
  files?: Array<{ file: string; name: string }>
  failed?: number
}

/** `null` for a line that isn't one. A file is a name in the folder it was given, never a path out of it. */
export function photoLine(text: string): PhotoLine | null {
  let line: PhotoLine
  try {
    line = JSON.parse(text) as PhotoLine
  } catch {
    return null
  }
  if (typeof line !== 'object' || line === null) return null
  if (!line.files) return line
  return { ...line, files: line.files.filter(({ file, name }) => /^\d+(\.\w+)?$/.test(file) && typeof name === 'string') }
}
