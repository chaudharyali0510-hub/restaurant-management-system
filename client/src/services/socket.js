import { io } from 'socket.io-client';
import { ASSET_ORIGIN } from './api';

let socket = null;

export function getSocket() {
  if (!socket) {
    socket = io(ASSET_ORIGIN, {
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1500,
    });
  }
  return socket;
}

// Re-authenticate the socket connection after login or logout so room memberships refresh immediately.
export function reconnectSocket() {
  if (!socket) return;
  socket.disconnect();
  socket.connect();
}
