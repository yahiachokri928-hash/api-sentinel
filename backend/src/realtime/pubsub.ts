import IORedis from 'ioredis';
import { env } from '../config/env';
import { REALTIME_CHANNEL, RealtimeMessage } from './events';

let publisher: IORedis | null = null;
let subscriber: IORedis | null = null;

function getPublisher(): IORedis {
  if (!publisher) {
    publisher = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
    publisher.on('error', (err) => {
      console.error('[PubSub:Pub] Redis error:', err.message);
    });
  }
  return publisher;
}

export async function publishRealtimeEvent(message: RealtimeMessage): Promise<void> {
  try {
    const pub = getPublisher();
    await pub.publish(REALTIME_CHANNEL, JSON.stringify(message));
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown publish error';
    console.error('[PubSub:Pub] Failed to publish event:', msg);
  }
}

export async function startRealtimeSubscriber(
  onMessage: (message: RealtimeMessage) => void
): Promise<void> {
  if (subscriber) {
    return;
  }

  subscriber = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
  subscriber.on('error', (err) => {
    console.error('[PubSub:Sub] Redis error:', err.message);
  });

  subscriber.on('message', (channel: string, raw: string) => {
    if (channel !== REALTIME_CHANNEL) {
      return;
    }

    try {
      const parsed = JSON.parse(raw) as RealtimeMessage;
      if (parsed && typeof parsed === 'object' && 'event' in parsed && 'payload' in parsed) {
        onMessage(parsed);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid JSON';
      console.error('[PubSub:Sub] Failed to parse message:', msg);
    }
  });

  await subscriber.subscribe(REALTIME_CHANNEL);
  console.log(`[PubSub] Subscribed to "${REALTIME_CHANNEL}"`);
}

export async function closeRealtimePublisher(): Promise<void> {
  if (publisher && publisher.status !== 'end' && publisher.status !== 'close') {
    await publisher.quit();
  }
  publisher = null;
}

export async function closeRealtimeSubscriber(): Promise<void> {
  if (subscriber && subscriber.status !== 'end' && subscriber.status !== 'close') {
    await subscriber.unsubscribe(REALTIME_CHANNEL).catch(() => undefined);
    await subscriber.quit();
  }
  subscriber = null;
}
