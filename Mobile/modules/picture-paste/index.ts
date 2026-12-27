import { type NativeModule, requireOptionalNativeModule } from 'expo'

declare class PicturePaste extends NativeModule<{ onPicture: (picture: { uri: string }) => void }> {}

/** `null` in the tests, and in a build from before it was added. */
export const native = requireOptionalNativeModule<PicturePaste>('PicturePaste')
