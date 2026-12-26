import * as webPushNs from 'web-push';
import { scoreboard, type Ball } from '@krikbuzz/shared';
import type { AppConfig } from '../config.js';
import type { MongoContext, PushSubscriptionDoc } from '../db/mongo.js';

const webPush =
  (webPushNs as unknown as { default?: typeof webPushNs }).default ?? webPushNs;

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
}

export interface PushSender {
  send(subscription: Pick<PushSubscriptionDoc, 'endpoint' | 'keys'>, payload: string): Promise<void>;
}

export class WebPushSender implements PushSender {
  constructor(publicKey: string, privateKey: string, subject: string) {
    webPush.setVapidDetails(subject, publicKey, privateKey);
  }

  async send(
    subscription: Pick<PushSubscriptionDoc, 'endpoint' | 'keys'>,
    payload: string
  ): Promise<void> {
    await webPush.sendNotification(
      {
        endpoint: subscription.endpoint,
        keys: subscription.keys,
      },
      payload,
      { TTL: 60 }
    );
  }
}

export function createPushSender(config: AppConfig): PushSender | undefined {
  if (!config.VAPID_PUBLIC_KEY || !config.VAPID_PRIVATE_KEY) {
    return undefined;
  }
  return new WebPushSender(
    config.VAPID_PUBLIC_KEY,
    config.VAPID_PRIVATE_KEY,
    config.VAPID_SUBJECT
  );
}

const PUSH_BATCH_CONCURRENCY = 5;

export class PushService {
  constructor(
    private readonly mongo: MongoContext,
    private readonly sender?: PushSender
  ) {}

  isEnabled(): boolean {
    return Boolean(this.sender);
  }

  async notifyWicket(ball: Ball): Promise<void> {
    if (!this.sender || !ball.wicket) {
      return;
    }

    const subs = await this.mongo.pushSubscriptions.find({ matchId: ball.matchId }).toArray();
    if (subs.length === 0) {
      return;
    }

    const roundBalls = (await this.mongo.balls
      .find({ matchId: ball.matchId, round: ball.round, innings: ball.innings }, { projection: { _id: 0 } })
      .sort({ seq: 1 })
      .toArray()) as Ball[];

    const sb = scoreboard(roundBalls, ball.innings, ball.round);
    const body = `WICKET! ${ball.wicket.playerOut} out, ${sb.runs}/${sb.wickets} after ${sb.overs}`;
    const payload = JSON.stringify({
      title: 'Krikbuzz Live',
      body,
      url: `/match/${ball.matchId}`,
      tag: `wicket-${ball.matchId}-${ball.seq}`,
    } satisfies PushPayload);

    for (let i = 0; i < subs.length; i += PUSH_BATCH_CONCURRENCY) {
      const batch = subs.slice(i, i + PUSH_BATCH_CONCURRENCY);
      await Promise.allSettled(
        batch.map(async (sub) => {
          try {
            await this.sender!.send(sub, payload);
          } catch (err: unknown) {
            const statusCode =
              typeof err === 'object' &&
              err !== null &&
              'statusCode' in err &&
              typeof err.statusCode === 'number'
                ? err.statusCode
                : undefined;

            if (statusCode === 404 || statusCode === 410) {
              await this.mongo.pushSubscriptions
                .deleteOne({ endpoint: sub.endpoint })
                .catch(() => undefined);
            }
          }
        })
      );
    }
  }
}
