import { io } from "socket.io-client";
import { apiUrl } from "./karaokeApi";

let socket = null;
let socketRoomCode = null;

export const getSocket = (roomCode) => {
  if (socket && socketRoomCode !== roomCode) {
    socket.disconnect();
    socket = null;
  }
  if (!socket) {
    socket = io(apiUrl, {
      auth: { roomCode },
      transports: ["websocket"],
      forceNew: true,
    });
    socketRoomCode = roomCode;
  }
  return socket;
};
