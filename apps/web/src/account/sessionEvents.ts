import {safeRandomUuid} from '../utils/randomUuid';

export const accountSessionRevisionKey = 'swmusic.account-session-revision';

export function publishAccountSessionChange() {
  try {localStorage.setItem(accountSessionRevisionKey, safeRandomUuid());} catch { /* Revalidate on focus as a fallback. */ }
}
