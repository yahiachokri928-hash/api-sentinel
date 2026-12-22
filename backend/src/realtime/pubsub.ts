import { EventEmitter } from 'events';
import { REALTIME_CHANNEL, RealtimeMessage } from './events';

// MOCKED — in-process EventEmitter pub/sub replacing Redis Pub/Sub
const emitter = new EventEmitter();

export async function publishRealtimeEvent(message: RealtimeMessage): Promise<void> {
  emitter.emit(REALTIME_CHANNEL, message);
}

export async function startRealtimeSubscriber(
  onMessage: (message: RealtimeMessage) => void
): Promise<void> {
  emitter.removeAllListeners(REALTIME_CHANNEL);
  emitter.on(REALTIME_CHANNEL, (message: RealtimeMessage) => {
    onMessage(message);
  });
  console.log(`[PubSub] Subscribed to "${REALTIME_CHANNEL}" (in-process)`);
}

export async function closeRealtimePublisher(): Promise<void> {
  // no-op
}

export async function closeRealtimeSubscriber(): Promise<void> {
  emitter.removeAllListeners(REALTIME_CHANNEL);
}
