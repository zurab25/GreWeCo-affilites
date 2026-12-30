/**
 * Partner activation requires a Firebase ID token with email_verified.
 * A valid invite alone is not enough.
 */
export function isIdTokenEmailVerified(decoded: {
  email_verified?: boolean;
}): boolean {
  return decoded.email_verified === true;
}

export const EMAIL_NOT_VERIFIED_MESSAGE =
  "Email not verified. Please verify your email first.";

export const EMAIL_NOT_VERIFIED_CODE = "EMAIL_NOT_VERIFIED" as const;
