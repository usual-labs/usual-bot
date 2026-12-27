/** Languages by name: the phone's engine has no `Intl.DisplayNames`. These are the ones iOS has voices for. */
const languages: Record<string, string> = {
  ar: 'Arabic', bg: 'Bulgarian', bho: 'Bhojpuri', bn: 'Bangla', ca: 'Catalan', cs: 'Czech', da: 'Danish', de: 'German', el: 'Greek', en: 'English', es: 'Spanish', eu: 'Basque', fa: 'Persian', fi: 'Finnish', fr: 'French', gl: 'Galician', he: 'Hebrew', hi: 'Hindi', hr: 'Croatian', hu: 'Hungarian', id: 'Indonesian', it: 'Italian', ja: 'Japanese', kk: 'Kazakh', kn: 'Kannada', ko: 'Korean', lt: 'Lithuanian', mr: 'Marathi', ms: 'Malay', nb: 'Norwegian', nl: 'Dutch', pl: 'Polish', pt: 'Portuguese', ro: 'Romanian', ru: 'Russian', sk: 'Slovak', sl: 'Slovenian', sv: 'Swedish', ta: 'Tamil', te: 'Telugu', th: 'Thai', tr: 'Turkish', uk: 'Ukrainian', vi: 'Vietnamese', yue: 'Cantonese', zh: 'Chinese'
}
const places: Record<string, string> = {
  AR: 'Argentina', AU: 'Australia', BE: 'Belgium', BR: 'Brazil', CA: 'Canada', CL: 'Chile', CN: 'China mainland', CO: 'Colombia', ES: 'Spain', FR: 'France', GB: 'United Kingdom', HK: 'Hong Kong', IE: 'Ireland', IN: 'India', MX: 'Mexico', NL: 'Netherlands', PT: 'Portugal', TW: 'Taiwan', US: 'United States', ZA: 'South Africa', '001': 'World', scotland: 'Scotland'
}

/** "English (Ireland)", or "Danish" where there's only one; the tag itself when it isn't known. */
export function languageName(tag: string): string {
  const [code = '', ...rest] = tag.split('-')
  const place = places[rest.at(-1) ?? '']
  const name = languages[code]
  return !name ? tag : place ? `${name} (${place})` : name
}
