/**
 * Port of UsualUI/Files/FileViewer.swift's `FileKind`, wider on the web: the viewer shows images,
 * PDFs, Markdown, plain text and code, audio and video. Anything else is a file to download.
 */
export type FileKind = 'image' | 'pdf' | 'markdown' | 'text' | 'audio' | 'video' | 'other'

const imageTypes: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml', avif: 'image/avif', heic: 'image/heic' }
const audioTypes: Record<string, string> = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', weba: 'audio/webm' }
const videoTypes: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', ogv: 'video/ogg' }

/** Code by extension, as shiki names the language. */
const codeLanguages: Record<string, string> = {
  ts: 'typescript', tsx: 'tsx', mts: 'typescript', cts: 'typescript', js: 'javascript', jsx: 'jsx', mjs: 'javascript', cjs: 'javascript',
  json: 'json', jsonc: 'jsonc', jsonl: 'json', py: 'python', rb: 'ruby', go: 'go', rs: 'rust', swift: 'swift', kt: 'kotlin', java: 'java',
  c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', hpp: 'cpp', cs: 'csharp', php: 'php', lua: 'lua', sh: 'shellscript', bash: 'shellscript',
  zsh: 'shellscript', fish: 'fish', ps1: 'powershell', yml: 'yaml', yaml: 'yaml', toml: 'toml', ini: 'ini', html: 'html', htm: 'html',
  css: 'css', scss: 'scss', less: 'less', sql: 'sql', xml: 'xml', vue: 'vue', svelte: 'svelte', diff: 'diff', patch: 'diff',
  dockerfile: 'docker', tf: 'hcl', hcl: 'hcl', graphql: 'graphql', proto: 'proto', r: 'r', scala: 'scala', ex: 'elixir', exs: 'elixir',
  erl: 'erlang', hs: 'haskell', ml: 'ocaml', clj: 'clojure', dart: 'dart', zig: 'zig', nix: 'nix', makefile: 'makefile', mk: 'makefile'
}
const plainText = new Set(['txt', 'log', 'csv', 'tsv', 'env', 'conf', 'cfg', 'text', 'rst', 'gitignore', 'srt', 'vtt'])

/** The file's extension, lowercase; a dotless name such as `Dockerfile` stands for itself. */
export function extensionOf(name: string): string {
  const base = name.split(/[\\/]/).pop()?.split(/[?#]/)[0] ?? ''
  const dot = base.lastIndexOf('.')
  return (dot > 0 ? base.slice(dot + 1) : base).toLowerCase()
}

export function fileKind(name: string, mime?: string): FileKind {
  const ext = extensionOf(name)
  if (ext in imageTypes || mime?.startsWith('image/')) return 'image'
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf'
  if (ext === 'md' || ext === 'markdown' || mime === 'text/markdown') return 'markdown'
  if (ext in audioTypes || mime?.startsWith('audio/')) return 'audio'
  if (ext in videoTypes || mime?.startsWith('video/')) return 'video'
  if (ext in codeLanguages || plainText.has(ext) || mime?.startsWith('text/') || mime === 'application/json') return 'text'
  return 'other'
}

/** The type to show the file as: the gateway's download is `application/octet-stream` whatever it is. */
export function mimeType(name: string, given?: string): string {
  const ext = extensionOf(name)
  if (given && given !== 'application/octet-stream') return given
  return imageTypes[ext] ?? audioTypes[ext] ?? videoTypes[ext] ?? (ext === 'pdf' ? 'application/pdf' : fileKind(name) === 'text' || ext === 'md' ? 'text/plain' : 'application/octet-stream')
}

/** The language shiki highlights the file as; `null` for plain text. */
export function codeLanguage(name: string): string | null {
  return codeLanguages[extensionOf(name)] ?? null
}
