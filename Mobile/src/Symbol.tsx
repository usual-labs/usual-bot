import { Image, type ImageProps } from 'expo-image'
import { useWindowDimensions, View } from 'react-native'

/** One of Apple's symbols, by its name in SF Symbols. It's never read out: what it's in says what it's for. */
export function Symbol({ name, size, color }: { name: string; size: number; color: string }) {
  return <Image source={`sf:${name}` as ImageProps['source']} style={{ width: size, height: size }} tintColor={color} contentFit="contain" accessible={false} />
}

/** Before words that may take several lines: level with the first, `line` points tall before iOS's text size. */
export function LeadSymbol({ line, ...symbol }: { name: string; size: number; color: string; line: number }) {
  const { fontScale } = useWindowDimensions()
  return (
    <View style={{ height: line * fontScale, justifyContent: 'center' }}>
      <Symbol {...symbol} />
    </View>
  )
}
