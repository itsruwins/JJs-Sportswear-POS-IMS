// Username-based accounts on top of Supabase Auth.
// Everyone signs up with a placeholder email derived from the username, so "Confirm email"
// must be off in Supabase Auth. Customers then change it to their own email with a code,
// and that change is what makes the email verified. Usernames are unique regardless of
// case, so the derived email is always lowercased.

export const USERNAME_PATTERN = /^[A-Za-z0-9_.]{3,30}$/;
export const USERNAME_HINT = "3–30 characters: letters, numbers, dots, or underscores.";
export const PASSWORD_MIN = 8;

/** Owner and staff: the password alone says who they are, so it has to be longer. */
export const STAFF_PASSWORD_MIN = 12;
/** Longer than this, the end wouldn't count (a limit of bcrypt, in bytes). */
const PASSWORD_MAX_BYTES = 72;

/** What's wrong with a password an owner or staff member picked, or null. */
export function checkStaffPassword(password: string, username: string) {
  if (password.length < STAFF_PASSWORD_MIN) return `Use at least ${STAFF_PASSWORD_MIN} characters.`;
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) return "That’s too long. Use 72 characters or fewer.";
  if (password.toLowerCase().includes(username.toLowerCase())) return "Leave your username out of it. Customers can see it.";
  if (new Set(password.toLowerCase()).size < 5) return "That’s too easy to guess. Try a few unrelated words.";
  return null;
}

// The domain keeps the shop's old name on purpose: every account's login address in Supabase Auth is stored
// with it, so changing it here alone would lock everyone out. People never see it.
const PLACEHOLDER_DOMAIN = "@jjsportswear.local";

export function usernameToEmail(username: string) {
  return `${username.trim().toLowerCase()}${PLACEHOLDER_DOMAIN}`;
}

/** True for an address made by usernameToEmail, which can't receive mail. */
export const isPlaceholderEmail = (email: string) => email.toLowerCase().endsWith(PLACEHOLDER_DOMAIN);

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** What's wrong with an email someone typed, or null. */
export function checkEmail(raw: string) {
  const email = raw.trim();
  if (!email) return "Enter your email.";
  if (email.length > 254 || !EMAIL_PATTERN.test(email) || isPlaceholderEmail(email)) return "That email doesn’t look right. Check it for typos.";
  return null;
}

/** The emailed codes, as set in Supabase Auth (Email OTP length and expiration). */
export const CODE_LENGTH = 6;
export const CODE_MINUTES = 10;
export const CODE_PATTERN = /^\d{6}$/;
/** Supabase sends an account one code a minute. */
export const CODE_WAIT_SECONDS = 60;

type AuthErrorLike = { code?: string; message?: string; status?: number } | null | undefined;

export type AuthFailure = { field: "username" | "password" | "email" | "code" | "form"; message: string };

export function describeSignUpError(error: AuthErrorLike): AuthFailure {
  const code = error?.code ?? "";
  const message = (error?.message ?? "").toLowerCase();
  if (code === "user_already_exists" || message.includes("already registered")) {
    return { field: "username", message: "That username is taken. Try another, or log in instead." };
  }
  if (message.includes("database error saving new user")) {
    // The profile trigger rejects case-insensitive duplicates and invalid usernames.
    return { field: "username", message: "That username can’t be used. It may already be taken, so try another." };
  }
  if (code === "weak_password" || message.includes("password")) {
    return { field: "password", message: error?.message ?? "Choose a stronger password." };
  }
  return networkOrGeneric(error);
}

export function describeLogInError(error: AuthErrorLike): AuthFailure {
  const code = error?.code ?? "";
  const message = (error?.message ?? "").toLowerCase();
  if (code === "invalid_credentials" || message.includes("invalid login credentials")) {
    return { field: "form", message: "That login and password don’t match. Check both and try again." };
  }
  if (error?.status === 429) return { field: "form", message: "Too many tries. Wait a few minutes, then try again." };
  return networkOrGeneric(error);
}

/** Why a code couldn't be sent. */
export function describeSendError(error: AuthErrorLike): AuthFailure {
  const code = error?.code ?? "";
  const message = (error?.message ?? "").toLowerCase();
  if (code === "email_exists" || message.includes("already been registered")) {
    return { field: "email", message: "Another account already uses that email. Log in to that one, or use a different email." };
  }
  if (code === "email_address_invalid" || code === "validation_failed" || code === "email_address_not_authorized") {
    return { field: "email", message: "We can’t send to that email. Check it for typos, or use a different one." };
  }
  if (error?.status === 429) {
    return message.includes("security purposes")
      ? { field: "form", message: "A code was just sent. Wait a minute before asking for another." }
      : { field: "form", message: "We’ve sent a lot of codes in the last hour. Try again in a little while." };
  }
  if (error?.status && error.status >= 500) return { field: "form", message: "We couldn’t send the code just now. Try again in a few minutes." };
  return networkOrGeneric(error);
}

/** Why a typed code wasn't accepted. */
export function describeCodeError(error: AuthErrorLike): AuthFailure {
  if (error?.code === "otp_expired" || error?.status === 403) {
    return { field: "code", message: "That code isn’t right, or it’s too old. Check the newest email, or send a new code." };
  }
  if (error?.status === 429) return { field: "code", message: "Too many tries. Wait a few minutes, then try again." };
  return { ...networkOrGeneric(error), field: "code" };
}

function networkOrGeneric(error: AuthErrorLike): AuthFailure {
  const message = (error?.message ?? "").toLowerCase();
  if (!error?.status || message.includes("fetch") || message.includes("network")) {
    return { field: "form", message: "We couldn’t reach the shop’s server. Check your connection and try again." };
  }
  return { field: "form", message: "Something went wrong on our side. Please try again in a moment." };
}
