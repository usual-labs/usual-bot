import { Image, type ImageProps } from 'expo-image'

/** One of Apple's symbols, by its name in SF Symbols. It's never read out: what it's in says what it's for. */
export function Symbol({ name, size, color }: { name: string; size: number; color: string }) {
  return <Image source={`sf:${name}` as ImageProps['source']} style={{ width: size, height: size }} tintColor={color} contentFit="contain" accessible={false} />
}
