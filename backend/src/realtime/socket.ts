import type { Server as HttpServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { ALLOWED_ORIGINS } from '../config/security';
import type { RealtimeMessage } from './events';

let io: SocketIOServer | null = null;

export function initSocketServer(httpServer: HttpServer): SocketIOServer {
  io = new SocketIOServer(httpServer, {
    cors: {
      origin: ALLOWED_ORIGINS,
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    },
  });

  io.on('connection', (socket) => {
    console.log(`[Socket] Client connected: ${socket.id}`);

    socket.on('disconnect', (reason) => {
      console.log(`[Socket] Client disconnected: ${socket.id} (${reason})`);
    });
  });

  console.log('[Socket] Socket.IO initialized');
  return io;
}

export function broadcastRealtimeEvent(message: RealtimeMessage): void {
  if (!io) {
    return;
  }
  io.emit(message.event, message.payload);
}

export async function closeSocketServer(): Promise<void> {
  if (!io) {
    return;
  }

  const instance = io;
  io = null;

  await new Promise<void>((resolve) => {
    instance.close(() => resolve());
  });
  console.log('[Socket] Closed');
}
