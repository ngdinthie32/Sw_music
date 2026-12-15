import {useCallback, useEffect, useRef, useState} from 'react';
import type {Track} from '@swmusic/contracts';
import {AccountRequestError, accountClient, type AccountUser, type LoginFields, type PasswordFields, type ProfileFields, type RegisterFields} from './client';
import {accountSessionRevisionKey, publishAccountSessionChange} from './sessionEvents';
import {configureTracking} from '../analytics/client';

const emptyFavorites: Track[] = [];

export function useAccountState() {
  const [user, setUser] = useState<AccountUser | null>(null);
  const [registrationInviteRequired, setRegistrationInviteRequired] = useState(false);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const [sessionRetry, setSessionRetry] = useState(0);
  const [favoriteData, setFavoriteData] = useState<{ownerId: string; tracks: Track[]} | null>(null);
  const [favoritesError, setFavoritesError] = useState('');
  const [favoritesRetry, setFavoritesRetry] = useState(0);
  const epoch = useRef(0);
  const activeUserId = useRef<string | undefined>(undefined);
  const pendingFavorites = useRef(new Set<string>());
  const importing = useRef(false);

  const adoptAccount = useCallback((next: AccountUser | null) => {
    if (activeUserId.current !== next?.id) configureTracking(false, next?.id);
    activeUserId.current = next?.id;
    epoch.current++;
    pendingFavorites.current.clear();
    importing.current = false;
    setUser(next);
    setFavoriteData(null);
    setFavoritesError('');
    setSessionError('');
    setSessionLoading(false);
  }, []);

  const observeSessionError = useCallback((error: unknown) => {
    if (!(error instanceof AccountRequestError)) return;
    if (error.status !== 401 && (error.status !== 409 || error.code !== 'account_scope_changed')) return;
    adoptAccount(null);
    setSessionLoading(true);
    setSessionRetry((previous) => previous + 1);
  }, [adoptAccount]);

  useEffect(() => {
    let pending: AbortController | undefined;
    function refresh() {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      const revision = epoch.current;
      void accountClient.session(controller.signal).then(({user, registrationInviteRequired: inviteRequired}) => {
        if (controller.signal.aborted || revision !== epoch.current) return;
        setRegistrationInviteRequired(Boolean(inviteRequired));
        if (activeUserId.current !== user?.id) adoptAccount(user);
        else {
          setUser(user);
          setSessionLoading(false);
          setSessionError('');
        }
      }).catch((error: Error) => {
        if (controller.signal.aborted || revision !== epoch.current) return;
        setSessionError(error.message);
        setSessionLoading(false);
      });
    }
    function storageChanged(event: StorageEvent) {
      if (event.key !== accountSessionRevisionKey) return;
      adoptAccount(null);
      setSessionLoading(true);
      refresh();
    }
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('storage', storageChanged);
    return () => {
      pending?.abort();
      window.removeEventListener('focus', refresh);
      window.removeEventListener('storage', storageChanged);
    };
  }, [adoptAccount, sessionRetry]);

  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    const revision = epoch.current;
    void accountClient.favorites(userId, controller.signal).then(({tracks}) => {
      if (!controller.signal.aborted && revision === epoch.current) setFavoriteData({ownerId: userId, tracks});
    }).catch((error: Error) => {
      if (controller.signal.aborted || revision !== epoch.current) return;
      setFavoritesError(error.message);
      observeSessionError(error);
    });
    return () => controller.abort();
  }, [userId, favoritesRetry, observeSessionError]);

  const readyFavorites = favoriteData?.ownerId === userId ? favoriteData : null;
  const favorites = readyFavorites?.tracks ?? emptyFavorites;
  const retryFavorites = () => {
    setFavoriteData(null);
    setFavoritesError('');
    setFavoritesRetry((previous) => previous + 1);
  };

  async function login(fields: LoginFields) {
    adoptAccount((await accountClient.login(fields)).user);
    publishAccountSessionChange();
  }

  async function register(fields: RegisterFields) {
    adoptAccount((await accountClient.register(fields)).user);
    publishAccountSessionChange();
  }

  async function logout() {
    if (!userId) return;
    const revision = epoch.current;
    try {
      await accountClient.logout(userId);
      if (revision === epoch.current) adoptAccount(null);
      publishAccountSessionChange();
    } catch (error) {
      if (revision === epoch.current) observeSessionError(error);
      throw error;
    }
  }

  async function updateProfile(fields: ProfileFields) {
    if (!userId) return;
    const revision = epoch.current;
    try {
      const response = await accountClient.updateProfile(userId, fields);
      if (revision === epoch.current) setUser(response.user);
    } catch (error) {
      if (revision === epoch.current) observeSessionError(error);
      throw error;
    }
  }

  async function changePassword(fields: PasswordFields) {
    if (!userId) return;
    const revision = epoch.current;
    try {
      await accountClient.changePassword(userId, fields);
      publishAccountSessionChange();
    } catch (error) {
      if (revision === epoch.current) observeSessionError(error);
      throw error;
    }
  }

  async function toggleFavorite(track: Track): Promise<'saved' | 'removed' | undefined> {
    if (!userId || pendingFavorites.current.has(track.id)) return;
    if (!readyFavorites || importing.current) throw new Error(favoritesError || 'Danh sách yêu thích đang tải. Vui lòng thử lại.');
    const revision = epoch.current;
    const exists = favorites.some((item) => item.id === track.id);
    pendingFavorites.current.add(track.id);
    try {
      if (exists) await accountClient.removeFavorite(userId, track.id);
      else await accountClient.saveFavorite(userId, track);
      if (revision !== epoch.current) return;
      setFavoriteData((current) => current?.ownerId === userId ? {...current,
        tracks: exists ? current.tracks.filter((item) => item.id !== track.id) : [...current.tracks, track]} : current);
      return exists ? 'removed' : 'saved';
    } catch (error) {
      if (revision === epoch.current) observeSessionError(error);
      throw error;
    } finally {
      if (revision === epoch.current) pendingFavorites.current.delete(track.id);
    }
  }

  async function importFavorites(tracks: Track[]) {
    if (!userId || !readyFavorites || importing.current || pendingFavorites.current.size > 0) {
      throw new Error(favoritesError || 'Danh sách đang cập nhật. Vui lòng thử lại.');
    }
    const revision = epoch.current;
    importing.current = true;
    try {
      for (let start = 0; start < tracks.length; start += 50) {
        if (revision !== epoch.current) return;
        await accountClient.importFavorites(userId, tracks.slice(start, start + 50));
      }
      if (revision !== epoch.current) return;
      const response = await accountClient.favorites(userId);
      if (revision === epoch.current) setFavoriteData({ownerId: userId, tracks: response.tracks});
    } catch (error) {
      if (revision === epoch.current) {
        observeSessionError(error);
        retryFavorites();
      }
      throw error;
    } finally {
      if (revision === epoch.current) importing.current = false;
    }
  }

  return {user, registrationInviteRequired, sessionLoading, sessionError, favorites, favoritesReady: Boolean(readyFavorites), favoritesError,
    retryFavorites, login, register, logout, updateProfile, changePassword, toggleFavorite, importFavorites};
}
