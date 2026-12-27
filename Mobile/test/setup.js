jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'))
jest.mock('react-native-reanimated', () => require('react-native-reanimated/mock'))
// The list and the Markdown view are native; here they're what they'd be given.
jest.mock('@legendapp/list/keyboard', () => {
  const React = require('react')
  const { View } = require('react-native')
  return {
    KeyboardAwareLegendList: ({ data, renderItem, keyExtractor }) => React.createElement(View, null, data.map((item, index) => React.createElement(React.Fragment, { key: keyExtractor(item) }, renderItem({ item, index })))),
    useKeyboardChatComposerInset: () => ({ contentInsetEndAdjustment: { value: 0 }, onComposerLayout: () => {} }),
    useKeyboardScrollToEnd: () => ({ freeze: { value: false }, scrollMessageToEnd: async () => {} })
  }
})
jest.mock('react-native-enriched-markdown', () => {
  const React = require('react')
  const { Text } = require('react-native')
  return { EnrichedMarkdownText: ({ markdown }) => React.createElement(Text, null, markdown) }
})
