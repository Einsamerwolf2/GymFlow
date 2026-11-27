import { decryptBackup } from './backup.js';

const [source, destination] = process.argv.slice(2);
const key = process.env.BACKUP_ENCRYPTION_KEY ?? '';
if (!source || !destination || !/^[0-9a-f]{64}$/i.test(key)) {
  console.error(
    'Usage: BACKUP_ENCRYPTION_KEY=<64 hex> node dist/restore-backup.js <backup.dump.enc> <output.dump>',
  );
  process.exit(1);
}
await decryptBackup(source, destination, Buffer.from(key, 'hex'));
console.log(`Decrypted to ${destination}. Restore with: pg_restore --clean --no-owner -d <database> ${destination}`);
