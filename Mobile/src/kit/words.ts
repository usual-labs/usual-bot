/** "Forge, Atlas and Scribe". */
export const conjunction = (names: string[]): string => new Intl.ListFormat(undefined, { type: 'conjunction' }).format(names)
