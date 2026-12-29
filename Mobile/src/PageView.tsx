import type { ComponentType, RefAttributes } from 'react'
import { WebView, type WebViewProps } from 'react-native-webview'

export type Page = WebView

/** A web page inside the app. The library's own type says it takes nothing, with this React's types. */
export const PageView = WebView as unknown as ComponentType<WebViewProps & RefAttributes<Page>>
