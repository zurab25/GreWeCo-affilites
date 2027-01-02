/**
 * Detect Firebase emulator usage (client + Admin).
 * Safe for both browser and Node.
 */

export function isAuthEmulatorEnabled(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST ||
      process.env.FIREBASE_AUTH_EMULATOR_HOST
  );
}

export function isFirestoreEmulatorEnabled(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST ||
      process.env.FIRESTORE_EMULATOR_HOST
  );
}

export function isEmulatorMode(): boolean {
  return (
    process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true" ||
    isAuthEmulatorEnabled() ||
    isFirestoreEmulatorEnabled()
  );
}

export const EMULATOR_DEFAULTS = {
  authHost: "127.0.0.1:9099",
  firestoreHost: "127.0.0.1:8080",
  projectId: "greweco-bf4e0",
} as const;
