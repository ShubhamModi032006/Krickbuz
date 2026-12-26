import * as webPushNs from 'web-push';

const webPush =
  (webPushNs as unknown as { default?: typeof webPushNs }).default ?? webPushNs;

const keys = webPush.generateVAPIDKeys();
console.log('Add these to your environment / secrets:');
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
console.log('VAPID_SUBJECT=mailto:admin@krikbuzz.live');
