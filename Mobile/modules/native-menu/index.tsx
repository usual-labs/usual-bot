import { requireNativeView, requireOptionalNativeModule } from 'expo'
import type { ComponentType, ReactNode } from 'react'
import type { ViewProps } from 'react-native'

export interface NativeMenuItem {
  id: string
  title: string
  detail?: string
  /** An SF Symbol. */
  symbol?: string
  isDestructive?: boolean
  isDisabled?: boolean
  isOn?: boolean
  items?: NativeMenuItem[]
  isInline?: boolean
}

export interface NativeMenuProps extends ViewProps {
  items: NativeMenuItem[]
  title?: string
  holds?: boolean
  corner?: number
  label?: string
  onChoose: (event: { nativeEvent: { id: string } }) => void
  onShown?: () => void
  children?: ReactNode
}

/** `null` in the tests, and in a build from before it was added. */
export const NativeMenuView: ComponentType<NativeMenuProps> | null = requireOptionalNativeModule('NativeMenu') ? requireNativeView<NativeMenuProps>('NativeMenu') : null
