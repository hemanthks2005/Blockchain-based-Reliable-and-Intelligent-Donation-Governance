import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import * as authService from '../services/auth.service';

const AuthContext = createContext(null);

export const ROLES = {
  DONOR: 'DONOR',
  BENEFICIARY: 'BENEFICIARY',
  ADMIN: 'ADMIN',
};

export function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(() => {
    const saved = localStorage.getItem('bridge_user');
    return saved ? JSON.parse(saved) : null;
  });

  const [token, setToken] = useState(() => localStorage.getItem('bridge_token') || null);
  const [loading, setLoading] = useState(true);

  // Validate token on initial mount
  useEffect(() => {
    let isMounted = true;
    async function verifyAuth() {
      const storedToken = localStorage.getItem('bridge_token');
      if (storedToken) {
        try {
          const user = await authService.fetchMe(storedToken);
          if (isMounted) {
            setCurrentUser(user);
            setToken(storedToken);
          }
        } catch (_err) {
          if (isMounted) {
            setCurrentUser(null); setToken(null);
            localStorage.removeItem('bridge_token'); localStorage.removeItem('bridge_user');
          }
        }
      }
      if (isMounted) setLoading(false);
    }

    verifyAuth();
    return () => {
      isMounted = false;
    };
  }, []);

  // Sync state to localStorage
  useEffect(() => {
    if (currentUser) {
      localStorage.setItem('bridge_user', JSON.stringify(currentUser));
    } else {
      localStorage.removeItem('bridge_user');
    }
  }, [currentUser]);

  useEffect(() => {
    if (token) {
      localStorage.setItem('bridge_token', token);
    } else {
      localStorage.removeItem('bridge_token');
    }
  }, [token]);

  // Login handler
  const login = useCallback(async (email, password) => {
    const result = await authService.login({ email, password });
    // Dashboard effects can run before React's storage-sync effects.
    localStorage.setItem('bridge_token', result.accessToken);
    localStorage.setItem('bridge_user', JSON.stringify(result.user));
    setCurrentUser(result.user);
    setToken(result.accessToken);
    return result;
  }, []);

  // Register handler
  const register = useCallback(async (payload) => {
    const result = await authService.register(payload);
    if (result.data?.accessToken) {
      localStorage.setItem('bridge_token', result.data.accessToken);
      setCurrentUser({
        id: result.data.userId,
        name: result.data.name,
        email: result.data.email,
        role: result.data.role,
        walletAddress: result.data.walletAddress,
      });
      setToken(result.data.accessToken);
    }
    return result;
  }, []);

  // Logout handler
  const logout = useCallback(async () => {
    if (token) {
      await authService.logout(token);
    }
    setCurrentUser(null);
    setToken(null);
    localStorage.removeItem('bridge_token');
    localStorage.removeItem('bridge_user');
  }, [token]);

  // Role changes require authentication as the corresponding account.
  const switchRole = useCallback(() => {
    window.location.assign('/login');
  }, []);

  // Update profile handler
  const updateProfile = useCallback(async (profileData) => {
    let updated = null;
    if (token) {
      try {
        updated = await authService.updateProfile(token, profileData);
      } catch (err) {
        console.warn('Backend updateProfile notice (using local update fallback):', err.message);
      }
    }
    const finalUser = updated || {
      ...currentUser,
      ...profileData,
      updatedAt: new Date().toISOString(),
    };
    setCurrentUser(finalUser);
    localStorage.setItem('bridge_user', JSON.stringify(finalUser));
    return finalUser;
  }, [token, currentUser]);

  const value = {
    currentUser,
    user: currentUser, // alias for convenience
    token,
    role: currentUser?.role || null,
    isAuthenticated: Boolean(currentUser && token),
    loading,
    login,
    register,
    logout,
    switchRole,
    updateProfile,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
