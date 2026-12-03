import { useCallback, useEffect, useMemo, useState } from "react";
import { GoogleOAuthProvider } from "@react-oauth/google";
import { AuthContext } from "./authContext";
import { apiFetch, apiJson } from "./karaokeApi";

const SESSION_KEY = "karaokeSession";

const readToken = () => {
  try {
    return localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
};

const writeToken = (token) => {
  try {
    if (token) {
      localStorage.setItem(SESSION_KEY, token);
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // storage can be blocked, the session then only lasts for this visit
  }
};

const AuthStateProvider = ({ children }) => {
  const [token, setToken] = useState(readToken);
  const [user, setUser] = useState(null);
  const [room, setRoom] = useState(null);
  const [loading, setLoading] = useState(() => !!readToken());

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    apiJson("/auth/me", { token })
      .then((data) => {
        if (!cancelled) {
          setUser(data.user);
          setRoom(data.room);
        }
      })
      .catch((e) => {
        if (!cancelled && e.status === 401) {
          writeToken(null);
          setToken(null);
          setUser(null);
          setRoom(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => { cancelled = true; };
  }, [token]);

  const signIn = useCallback(async (credential) => {
    const data = await apiJson("/auth/google", { method: "POST", json: { credential } });
    writeToken(data.token);
    setUser(data.user);
    setRoom(data.room);
    setToken(data.token);
    return data;
  }, []);

  const signOut = useCallback(() => {
    apiFetch("/auth/session", { method: "DELETE", token }).catch(() => {});
    writeToken(null);
    setToken(null);
    setUser(null);
    setRoom(null);
  }, [token]);

  const resetRoomCode = useCallback(async () => {
    const data = await apiJson("/rooms/mine/reset-code", { method: "POST", token });
    setRoom({ code: data.code });
    return data.code;
  }, [token]);

  const value = useMemo(
    () => ({ token, user, room, loading, signIn, signOut, resetRoomCode }),
    [token, user, room, loading, signIn, signOut, resetRoomCode]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

const AuthProvider = ({ children }) => (
  <GoogleOAuthProvider clientId={import.meta.env.VITE_GOOGLE_CLIENT_ID || ""}>
    <AuthStateProvider>{children}</AuthStateProvider>
  </GoogleOAuthProvider>
);

export default AuthProvider;
