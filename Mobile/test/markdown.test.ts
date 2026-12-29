/** The view that draws replies has colours of its own for a light page: one we don't set is unreadable in the dark. */
import '../src/phone/globals'
import { markdownStyle } from '../src/chat/markdownStyle'
import { lettersOf } from '../src/chat/size'
import { darkTheme } from '../src/theme'

type Sections = Record<string, Record<string, unknown>>
const { normalizeMarkdownStyle } = jest.requireActual('react-native-enriched-markdown/src/normalizeMarkdownStyle') as { normalizeMarkdownStyle: (style: object) => Sections }

// Clear, or black behind a video, whatever the page.
const fine = ['link.backgroundColor', 'video.backgroundColor']

it('sets every colour the reply view would otherwise choose for a light page', () => {
  const ours = markdownStyle(darkTheme, lettersOf(18)) as Sections
  const unset = Object.entries(normalizeMarkdownStyle({})).flatMap(([section, style]) =>
    Object.entries(style)
      .filter(([key, value]) => /color$/i.test(key) && value !== undefined && ours[section]?.[key] === undefined)
      .map(([key]) => `${section}.${key}`)
  )
  expect(unset.filter((name) => !fine.includes(name))).toEqual([])
})
