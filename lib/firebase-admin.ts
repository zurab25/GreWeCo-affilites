import { initializeApp, getApps, cert, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

import {
  EMULATOR_DEFAULTS,
  isAuthEmulatorEnabled,
  isEmulatorMode,
  isFirestoreEmulatorEnabled,
} from "@/lib/emulator";

let _app: App | null = null;
let _auth: Auth | null = null;
let _db: Firestore | null = null;
let _emulatorEnvApplied = false;

function applyEmulatorEnv() {
  if (_emulatorEnvApplied) return;
  if (!isEmulatorMode() && !isAuthEmulatorEnabled() && !isFirestoreEmulatorEnabled()) {
    return;
  }

  if (!process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    process.env.FIREBASE_AUTH_EMULATOR_HOST =
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST ||
      EMULATOR_DEFAULTS.authHost;
  }
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    process.env.FIRESTORE_EMULATOR_HOST =
      process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST ||
      EMULATOR_DEFAULTS.firestoreHost;
  }

  _emulatorEnvApplied = true;
}

function getAdminApp(): App {
  if (_app) return _app;

  applyEmulatorEnv();

  const apps = getApps();
  if (apps.length > 0) {
    _app = apps[0];
    return _app;
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    EMULATOR_DEFAULTS.projectId;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (isEmulatorMode() || isAuthEmulatorEnabled() || isFirestoreEmulatorEnabled()) {
    // Emulator: no real credentials required
    _app = initializeApp({ projectId });
  } else if (projectId && clientEmail && privateKey) {
    _app = initializeApp({
      credential: cert({ projectId, clientEmail, privateKey }),
      projectId,
    });
  } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    _app = initializeApp({ projectId: projectId || undefined });
  } else {
    _app = initializeApp({ projectId: projectId || undefined });
  }

  return _app;
}

export function getAdminAuth(): Auth {
  if (_auth) return _auth;
  applyEmulatorEnv();
  _auth = getAuth(getAdminApp());
  return _auth;
}

export function getAdminFirestore(): Firestore {
  if (_db) return _db;
  applyEmulatorEnv();
  _db = getFirestore(getAdminApp());
  return _db;
}

export function isAdminConfigured(): boolean {
  if (isEmulatorMode() || isAuthEmulatorEnabled() || isFirestoreEmulatorEnabled()) {
    return true;
  }
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY;
  const credentials = process.env.GOOGLE_APPLICATION_CREDENTIALS;

  return Boolean(
    (projectId && clientEmail && privateKey) || credentials || projectId
  );
}
