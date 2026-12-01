import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import api from '../api/client';
import { clearSignedIn, isSignedIn, markSignedIn } from '../utils/session';

const AuthUserContext = createContext(null);

export function AuthUserProvider({ children }) {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [permissions, setPermissions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refreshInflight = useRef(null);
  const refreshUser = useCallback(async () => {
    if (refreshInflight.current) return refreshInflight.current;
    setError('');
    const run = (async () => {
      try {
        const { data } = await api.get('/api/users/me');
        markSignedIn();
        setUser(data);
        setPermissions(Array.isArray(data.permissions) ? data.permissions : []);
        return data;
      } catch (err) {
        const code = err.response?.data?.code;
        if (
          err.response?.status === 401 ||
          (err.response?.status === 403 &&
            (code === 'ACCOUNT_BLOCKED' ||
              code === 'ACCOUNT_DEACTIVATED' ||
              code === 'ACCOUNT_LOCKED' ||
              code === 'ACCOUNT_RESIGNED' ||
              code === 'SESSION_REVOKED' ||
              code === 'SESSION_REQUIRED'))
        ) {
          clearSignedIn();
          navigate('/', { replace: true });
          return null;
        }
        setError(err.response?.data?.message || 'Failed to load account.');
        return null;
      } finally {
        refreshInflight.current = null;
      }
    })();
    refreshInflight.current = run;
    return run;
  }, [navigate]);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      if (!isSignedIn()) {
        // Cookie may still be valid after flag cleared — try once silently.
        try {
          const { data } = await api.get('/api/users/me');
          if (!active) return;
          markSignedIn();
          setUser(data);
          setPermissions(Array.isArray(data.permissions) ? data.permissions : []);
        } catch {
          if (!active) return;
        } finally {
          if (active) setLoading(false);
        }
        return;
      }
      const data = await refreshUser();
      if (!active) return;
      setLoading(false);
      if (!data) return;
    })();
    return () => {
      active = false;
    };
  }, [refreshUser]);

  /**
   * @param {{ clearPush?: boolean }} [options]
   * clearPush: only for explicit user Logout — never for inactivity / 401 / expiry.
   */
  const logout = useCallback((options = {}) => {
    const clearPush = options.clearPush === true;
    void (async () => {
      if (clearPush) {
        try {
          const { clearDevicePushSubscription } = await import('../utils/pushNotifications');
          await clearDevicePushSubscription({ timeoutMs: 2500 });
        } catch {
          /* ignore */
        }
      }
      try {
        await api.post('/api/auth/logout', null, { skipSuccessPopup: true });
      } catch {
        /* still clear local flag */
      }
      clearSignedIn();
      setUser(null);
      setPermissions([]);
      navigate('/', { replace: true });
    })();
  }, [navigate]);

  const value = useMemo(
    () => ({
      user,
      setUser,
      permissions,
      loading,
      error,
      refreshUser,
      logout,
      role: user?.role ?? null,
    }),
    [user, permissions, loading, error, refreshUser, logout]
  );

  return <AuthUserContext.Provider value={value}>{children}</AuthUserContext.Provider>;
}

export function useAuthUser() {
  const ctx = useContext(AuthUserContext);
  if (!ctx) {
    throw new Error('useAuthUser must be used within AuthUserProvider');
  }
  return ctx;
}
