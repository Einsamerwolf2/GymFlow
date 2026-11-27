#!/usr/bin/env node
// PLUTOKEYS command line: keys, offline signing and license/request management.
import { generateKeyPairSync, createPublicKey } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { approveRequest, denyRequest } from './engine.mjs';
import { loadSigner } from './signer.mjs';
import { Store, isGymSlug, isInstallationId } from './store.mjs';

const [command, ...rest] = process.argv.slice(2);
const options = {};
for (let index = 0; index < rest.length; index += 2) {
  options[rest[index].replace(/^--/, '')] = rest[index + 1];
}
const dataPath = process.env.PLUTOKEYS_DATA ?? './plutokeys-data.json';

function fail(message) {
  console.error(message);
  process.exit(1);
}

const commands = {
  keygen() {
    const passphrase = process.env.PLUTOKEYS_KEY_PASSPHRASE;
    if (!passphrase || passphrase.length < 12) {
      fail('Set PLUTOKEYS_KEY_PASSPHRASE (12+ characters) to encrypt the private key.');
    }
    const out = options.out ?? 'plutokeys-private.pem';
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    writeFileSync(
      out,
      privateKey.export({
        type: 'pkcs8',
        format: 'pem',
        cipher: 'aes-256-cbc',
        passphrase,
      }),
      { mode: 0o600, flag: 'wx' },
    );
    console.log(`Private key written to ${out}. Keep it offline and back it up.`);
    console.log('Public key (put in ACTIVATION_PUBLIC_KEYS of each Reception):');
    console.log(publicKey.export({ type: 'spki', format: 'der' }).toString('base64'));
  },

  publickey() {
    const privateKey = readFileSync(process.env.PLUTOKEYS_PRIVATE_KEY, 'utf8');
    const key = createPublicKey({
      key: privateKey,
      passphrase: process.env.PLUTOKEYS_KEY_PASSPHRASE,
    });
    console.log(key.export({ type: 'spki', format: 'der' }).toString('base64'));
  },

  // Offline manual approval: no service or internet needed.
  sign() {
    if (!isInstallationId(options.installation) || !isGymSlug(options.gym)) {
      fail('Usage: sign --installation <uuid> --gym <slug> [--minutes 60]');
    }
    const minutes = Number(options.minutes ?? '60');
    const signer = loadSigner();
    console.log(
      signer({
        installationId: options.installation,
        gymSlug: options.gym,
        lifetimeSeconds: Math.round(minutes * 60),
      }),
    );
  },

  'license-add'() {
    if (!isGymSlug(options.gym)) {
      fail('Usage: license-add --gym <slug> [--mode auto|manual] [--max 1] [--expires ISO-date] [--note text]');
    }
    const mode = options.mode === 'manual' ? 'manual' : 'auto';
    const store = new Store(dataPath);
    const { key, license } = store.addLicense({
      gymSlug: options.gym,
      mode,
      maxInstallations: Number(options.max ?? '1'),
      expiresAt: options.expires ?? null,
      note: options.note,
    });
    console.log(`License key (shown once): ${key}`);
    console.log(`id=${license.id} gym=${license.gymSlug} mode=${mode} max=${license.maxInstallations}`);
  },

  'license-revoke'() {
    const store = new Store(dataPath);
    const license = store.data.licenses.find((item) => item.id === options.id);
    if (!license) fail('License not found.');
    license.revoked = true;
    store.log('license.revoked', { licenseId: license.id });
    store.save();
    console.log('Revoked.');
  },

  licenses() {
    const store = new Store(dataPath);
    for (const license of store.data.licenses) {
      console.log(
        `${license.id} gym=${license.gymSlug} mode=${license.mode} installations=${license.installations.length}/${license.maxInstallations} revoked=${license.revoked}`,
      );
    }
  },

  pending() {
    const store = new Store(dataPath);
    for (const request of store.data.requests.filter((item) => item.status === 'pending')) {
      console.log(`${request.id} gym=${request.gymSlug} installation=${request.installationId} at=${request.createdAt}`);
    }
  },

  approve() {
    const store = new Store(dataPath);
    const result = approveRequest({ store, signer: loadSigner(), requestId: options.id });
    if (result.status !== 'issued') fail(result.reason ?? 'Not approved.');
    console.log('Approved. The applicant collects the code through the bot/service, or send this code privately:');
    console.log(store.data.requests.find((item) => item.id === options.id)?.code);
  },

  deny() {
    const store = new Store(dataPath);
    console.log(denyRequest({ store, requestId: options.id }) ? 'Denied.' : 'Not found.');
  },
};

if (!commands[command]) {
  fail(`Commands: ${Object.keys(commands).join(', ')}`);
}
commands[command]();
