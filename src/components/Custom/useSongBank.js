import { useCallback, useEffect, useMemo, useState } from "react";
import { getYouTubeVideoId } from "@/util";
import { apiFetch, apiJson } from "./karaokeApi";

export const useSongBank = (token) => {
  const [saved, setSaved] = useState(() => new Map());

  const refresh = useCallback(async () => {
    if (!token) {
      setSaved(new Map());
      return;
    }
    try {
      const songs = await apiJson("/me/songs", { token });
      setSaved(new Map(songs.map((s) => [s.videoId, s.id])));
    } catch {
      // stars just show as unsaved if this fails
    }
  }, [token]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const isSaved = useCallback((link) => saved.has(getYouTubeVideoId(link)), [saved]);

  const toggle = useCallback(async (link, title, artist) => {
    const videoId = getYouTubeVideoId(link);
    const id = saved.get(videoId);
    if (id !== undefined) {
      const response = await apiFetch(`/me/songs/${id}`, { method: "DELETE", token });
      if (!response.ok && response.status !== 404) {
        throw new Error("Failed to remove the song");
      }
      setSaved((prev) => {
        const next = new Map(prev);
        next.delete(videoId);
        return next;
      });
      return;
    }
    const song = await apiJson("/me/songs", { method: "POST", token, json: { link, title, artist } });
    setSaved((prev) => new Map(prev).set(song.videoId, song.id));
  }, [saved, token]);

  return useMemo(() => ({ enabled: !!token, isSaved, toggle, refresh }), [token, isSaved, toggle, refresh]);
};
