import * as SecureStore from 'expo-secure-store'

/** Readable while the phone is locked, once it's been unlocked since starting; never leaves this phone. */
export const secureOptions: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }

/** Where the Keychain has what Hermes Mobile knows this phone by on one gateway. */
export const phoneKey = (gatewayId: string) => `phoneAccess.${gatewayId.replace(/[^\w.-]/g, '_')}`
