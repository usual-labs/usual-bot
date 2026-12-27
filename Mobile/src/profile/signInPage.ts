import * as WebBrowser from 'expo-web-browser'
import { sayProblem } from '../kit/dialogs'

/** A provider's sign-in page, over the app. The gateway hears back from the provider, not this phone, so nothing here waits for it. */
export const openSignInPage = (isDemo: boolean) => (url: string | null) => {
  if (url && !isDemo) WebBrowser.openBrowserAsync(url).catch((error: unknown) => sayProblem('The sign-in page didn’t open', error))
}
