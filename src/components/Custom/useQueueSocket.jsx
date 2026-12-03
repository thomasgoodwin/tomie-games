import { useEffect, useRef } from "react";
import { getSocket } from "./Socket";

// handlers are read through a ref so the listener always calls the latest ones without resubscribing
export const useQueueSocket = (roomCode, handlers) => {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    if (!roomCode) {
      return;
    }

    const socket = getSocket(roomCode);

    const handler = (payload) => {
      const h = handlersRef.current;
      if (payload.type === "song-added") {
        h.onSongAdded?.(payload.song);
      } else if (payload.type === "song-removed") {
        h.onSongRemoved?.(payload.id);
      } else if (payload.type === "all-songs-removed") {
        h.onAllSongsRemoved?.();
      } else if (payload.type === "admin-changed") {
        h.onAdminChanged?.();
      } else if (payload.type === "queue-reordered") {
        h.onQueueReordered?.(payload.currentIndex, payload.newIndex);
      } else if (payload.type === "room-closed") {
        h.onRoomClosed?.();
      }
    };
    socket.on("queue:updated", handler);

    return () => {
      socket.off("queue:updated", handler);
    };
  }, [roomCode]);
};
