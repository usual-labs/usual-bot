/** What a room says about files. */

/** What a message you're sending carries, beside it until the room has it. */
export function sendingFilesWords(files: readonly string[]): string {
  return files.length === 1 ? `Sending ${files[0]}…` : `Sending ${files.length} files…`
}
