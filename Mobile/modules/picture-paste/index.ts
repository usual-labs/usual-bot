import { type NativeModule, requireOptionalNativeModule } from 'expo'

/** `onKey`: Return or ⌘. on a hardware keyboard, in the field whose `testID` is `message-box`. */
declare class PicturePaste extends NativeModule<{ onPicture: (picture: { uri: string }) => void; onKey: (pressed: { key: 'send' | 'stop' }) => void }> {}

/** `null` in the tests, and in a build from before it was added. */
export const native = requireOptionalNativeModule<PicturePaste>('PicturePaste')
