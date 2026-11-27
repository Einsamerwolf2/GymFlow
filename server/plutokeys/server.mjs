import { createService } from './service.mjs';
import { loadSigner } from './signer.mjs';
import { Store } from './store.mjs';

const adminToken = process.env.PLUTOKEYS_ADMIN_TOKEN;
if (adminToken !== undefined && adminToken.length < 32) {
  throw new Error('PLUTOKEYS_ADMIN_TOKEN must have at least 32 characters.');
}

const app = createService({
  store: new Store(process.env.PLUTOKEYS_DATA ?? './plutokeys-data.json'),
  signer: loadSigner(),
  adminToken,
  botSecret: process.env.PLUTOKEYS_BOT_SECRET,
  trustProxy: process.env.PLUTOKEYS_TRUST_PROXY === '1' ? 1 : false,
});
const port = Number(process.env.PLUTOKEYS_PORT ?? '8787');
app.listen(port, process.env.PLUTOKEYS_HOST ?? '127.0.0.1', () => {
  console.log(`PLUTOKEYS listening on port ${port}`);
});
