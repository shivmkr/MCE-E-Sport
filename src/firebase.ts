import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const SUPER_ADMIN_EMAIL = 'shivamkumarsv616@gmail.com';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isAuthorizedAdminUser(user: User | null): boolean {
  if (!user) return false;
  return (
    Boolean(user.email) &&
    user.email!.toLowerCase() === SUPER_ADMIN_EMAIL &&
    user.emailVerified === true
  );
}

function formatFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  const message = err instanceof Error ? err.message : String(err || '');
  const host = typeof window !== 'undefined' ? window.location.hostname : '';

  switch (code) {
    case 'auth/unauthorized-domain':
      return `Domain "${host}" is not authorized in Firebase Auth. Open Firebase Console (mce-e-sport) → Authentication → Settings → Authorized domains and add "${host}".`;
    case 'auth/operation-not-allowed':
      return 'Google Sign-In is currently disabled in Firebase Console (mce-e-sport). Open Authentication → Sign-in method and enable the Google provider.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google Sign-In popup. Please allow popups for this site (or open the site in a new browser tab) and try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'The Google Sign-In popup was closed before finishing. Please click "Sign In with Google" again and complete sign-in.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Google Sign-In. Please check your internet connection and try again.';
    default:
      return message || 'Unable to sign in with Google.';
  }
}

export async function signInAdminWithGoogle(): Promise<User> {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    if (!isAuthorizedAdminUser(result.user)) {
      const signedEmail = result.user?.email || 'this account';
      await signOut(auth).catch(() => {});
      throw new Error(
        `Access denied for ${signedEmail}. Only the verified Super Admin account (${SUPER_ADMIN_EMAIL}) is authorized to manage this tournament.`
      );
    }
    return result.user;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code) {
      throw new Error(formatFirebaseAuthError(err));
    }
    throw err;
  }
}

export async function signOutAdmin(): Promise<void> {
  await signOut(auth);
}

let connectionChecked = false;
export async function testConnection(): Promise<void> {
  if (connectionChecked) return;
  connectionChecked = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

testConnection();
