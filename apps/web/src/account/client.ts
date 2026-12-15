import type {Track} from '@swmusic/contracts';

export type AccountUser = {id: string; email: string; displayName: string};
export type SessionResponse = {user: AccountUser | null; registrationInviteRequired?: boolean};
export type LoginFields = {email: string; password: string};
export type RegisterFields = LoginFields & {displayName: string; inviteCode?: string};
export type ProfileFields = Pick<AccountUser, 'displayName'>;
export type PasswordFields = {currentPassword: string; newPassword: string};
export type RecoveryCodesResponse = {recoveryCodes: string[]; count: number};
export type PasswordResetRequestResponse = {
  ok: boolean;
  delivery: 'email' | 'recovery_code';
  allowRecoveryCodeReset: boolean;
  message: string;
};
export type PasswordResetConfirmFields =
  | {email: string; recoveryCode: string; newPassword: string}
  | {token: string; newPassword: string};

export class AccountRequestError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {super(message);}
}

type AccountRequestInit = Omit<RequestInit, 'body'> & {body?: object};

async function request<T>(path: string, {body, ...init}: AccountRequestInit = {}): Promise<T> {
  let response: Response;
  try {
    const timeout = AbortSignal.timeout(12000);
    const headers = new Headers(init.headers);
    if (body) headers.set('Content-Type', 'application/json');
    response = await fetch(`/api/auth/${path}`, {
      ...init,
      signal: init.signal ? AbortSignal.any([timeout, init.signal]) : timeout,
      credentials: 'same-origin',
      cache: 'no-store',
      headers,
      ...(body && {body: JSON.stringify(body)})
    });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new AccountRequestError('Chưa kết nối được với máy chủ. Vui lòng thử lại.', 0);
  }
  if (response.status === 204) return undefined as T;
  const payload = response.headers.get('content-type')?.includes('application/json')
    ? await response.json().catch(() => null) : null;
  if (!response.ok || payload === null) {
    const message = typeof payload?.message === 'string' ? payload.message : 'Máy chủ tài khoản chưa phản hồi. Vui lòng thử lại.';
    const code = typeof payload?.error === 'string' ? payload.error : undefined;
    throw new AccountRequestError(message, response.status, code);
  }
  return payload as T;
}

function scopedRequest<T>(accountId: string, path: string, init: AccountRequestInit = {}) {
  return request<T>(path, {...init, headers: {'X-SWMusic-Account': accountId}});
}

export const accountClient = {
  session: (signal?: AbortSignal) => request<SessionResponse>('session', {signal}),
  login: (body: LoginFields) => request<{user: AccountUser}>('login', {method: 'POST', body}),
  register: (body: RegisterFields) => request<{user: AccountUser}>('register', {method: 'POST', body}),
  logout: (accountId: string) => scopedRequest<void>(accountId, 'logout', {method: 'POST'}),
  updateProfile: (accountId: string, body: ProfileFields) => scopedRequest<{user: AccountUser}>(accountId, 'profile', {method: 'PATCH', body}),
  changePassword: (accountId: string, body: PasswordFields) => scopedRequest<void>(accountId, 'password', {method: 'POST', body}),
  regenerateRecoveryCodes: (accountId: string, body: {currentPassword: string}) =>
    scopedRequest<RecoveryCodesResponse>(accountId, 'recovery-codes/regenerate', {method: 'POST', body}),
  requestPasswordReset: (body: {email: string}) =>
    request<PasswordResetRequestResponse>('password-reset/request', {method: 'POST', body}),
  confirmPasswordReset: (body: PasswordResetConfirmFields) =>
    request<{ok: boolean; message: string}>('password-reset/confirm', {method: 'POST', body}),
  favorites: (accountId: string, signal?: AbortSignal) => scopedRequest<{tracks: Track[]}>(accountId, 'favorites', {signal}),
  saveFavorite: (accountId: string, track: Track) => scopedRequest<void>(accountId, 'favorites', {method: 'PUT', body: {track}}),
  removeFavorite: (accountId: string, trackId: string) =>
    scopedRequest<void>(accountId, `favorites?${new URLSearchParams({trackId})}`, {method: 'DELETE'}),
  importFavorites: (accountId: string, tracks: Track[]) =>
    scopedRequest<unknown>(accountId, 'favorites/import', {method: 'POST', body: {tracks}})
};
