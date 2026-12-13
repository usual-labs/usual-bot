import { clipboard, Menu, type MenuItemConstructorOptions, shell, type WebContents } from 'electron'
import { destinationOf } from './policy.js'

/**
 * Right-click where the page has no menu of its own: spelling, cut, copy and paste in fields,
 * copying a selection or a link. A browser gives these; Electron leaves them to the app.
 */
export function addContextMenu(contents: WebContents, origin: string) {
  contents.on('context-menu', (_event, params) => {
    const items: MenuItemConstructorOptions[] = []
    if (params.misspelledWord) {
      for (const suggestion of params.dictionarySuggestions.slice(0, 5)) items.push({ label: suggestion, click: () => contents.replaceMisspelling(suggestion) })
      if (params.dictionarySuggestions.length === 0) items.push({ label: 'No Guesses Found', enabled: false })
      items.push({ label: 'Learn Spelling', click: () => contents.session.addWordToSpellCheckerDictionary(params.misspelledWord) }, { type: 'separator' })
    }
    if (params.linkURL && destinationOf(params.linkURL, origin) === 'external') {
      items.push({ label: 'Open Link in Browser', click: () => void shell.openExternal(params.linkURL) }, { label: 'Copy Link', click: () => clipboard.writeText(params.linkURL) }, { type: 'separator' })
    }
    if (params.isEditable) {
      items.push(
        { role: 'cut', enabled: params.editFlags.canCut },
        { role: 'copy', enabled: params.editFlags.canCopy },
        { role: 'paste', enabled: params.editFlags.canPaste },
        { role: 'selectAll', enabled: params.editFlags.canSelectAll }
      )
    } else if (params.selectionText) {
      items.push({ role: 'copy' })
    }
    while (items.at(-1)?.type === 'separator') items.pop()
    if (items.length) Menu.buildFromTemplate(items).popup()
  })
}
