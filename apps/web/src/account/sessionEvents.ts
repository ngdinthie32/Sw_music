export const accountSessionRevisionKey = 'swmusic.account-session-revision';

export function publishAccountSessionChange() {
  try {localStorage.setItem(accountSessionRevisionKey, crypto.randomUUID());} catch { /* Revalidate on focus as a fallback. */ }
}
