import { isLocalhost } from "@/util";

// not a valid room code, so it can't collide with a real room
export const DEMO_ROOM = "demo";

export const apiUrl = isLocalhost() ? import.meta.env.VITE_LOCAL_URL : import.meta.env.VITE_BACKEND_URL;

export const apiFetch = (path, { roomCode, token, json, headers, ...init } = {}) => fetch(`${apiUrl}${path}`, {
  ...init,
  headers: {
    ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
    ...(roomCode ? { "X-Room-Code": roomCode } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...headers,
  },
  body: json !== undefined ? JSON.stringify(json) : init.body,
});

export const apiJson = async (path, options) => {
  const response = await apiFetch(path, options);
  if (!response.ok) {
    const error = new Error(await response.text());
    error.status = response.status;
    throw error;
  }
  return response.json();
};
