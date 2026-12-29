/**
 * The one rule for what to call a signed-in person anywhere other people see
 * them: the call tile, the people panel, chat, attendance, notes. Used on the
 * server (Clerk's backend User) and in the browser (useUser()), so both
 * register the same name with Stream. Never falls back to the Clerk id.
 */
type NameSource = {
  firstName?: string | null;
  lastName?: string | null;
  fullName?: string | null;
  username?: string | null;
  primaryEmailAddress?: { emailAddress: string } | null;
  emailAddresses?: { emailAddress: string }[];
};

export function displayNameOf(u: NameSource): string {
  const full = u.fullName?.trim() || [u.firstName, u.lastName].filter(Boolean).join(" ").trim();
  if (full) return full;
  if (u.username?.trim()) return u.username.trim();
  const email = u.primaryEmailAddress?.emailAddress ?? u.emailAddresses?.[0]?.emailAddress;
  if (email) return email.split("@")[0];
  return "Syntra user";
}
