import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const gymSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function hashLicenseKey(key) {
  return createHash('sha256').update(String(key).trim().toUpperCase()).digest('hex');
}

export function isInstallationId(value) {
  return typeof value === 'string' && uuidPattern.test(value);
}

export function isGymSlug(value) {
  return typeof value === 'string' && value.length <= 80 && gymSlugPattern.test(value);
}

export class Store {
  constructor(path) {
    this.path = path;
    this.data = { licenses: [], requests: [], audit: [] };
    if (existsSync(path)) {
      this.data = { ...this.data, ...JSON.parse(readFileSync(path, 'utf8')) };
    }
  }

  reload() {
    if (existsSync(this.path)) {
      this.data = { ...this.data, ...JSON.parse(readFileSync(this.path, 'utf8')) };
    }
  }

  save() {
    mkdirSync(dirname(this.path), { recursive: true });
    const temporary = `${this.path}.${process.pid}.tmp`;
    writeFileSync(temporary, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    renameSync(temporary, this.path);
  }

  log(event, details = {}) {
    this.data.audit.push({ at: new Date().toISOString(), event, ...details });
    if (this.data.audit.length > 5000) {
      this.data.audit.splice(0, this.data.audit.length - 5000);
    }
  }

  addLicense({ gymSlug, mode, maxInstallations, expiresAt, note }) {
    const key = randomBytes(12)
      .toString('hex')
      .toUpperCase()
      .match(/.{4}/g)
      .join('-');
    const license = {
      id: randomUUID(),
      keyHash: hashLicenseKey(key),
      gymSlug,
      mode,
      maxInstallations,
      expiresAt: expiresAt ?? null,
      revoked: false,
      note: note ?? '',
      installations: [],
      failures: [],
      createdAt: new Date().toISOString(),
    };
    this.data.licenses.push(license);
    this.log('license.created', { licenseId: license.id, gymSlug });
    this.save();
    return { key, license };
  }

  findLicenseByKey(key) {
    const hash = hashLicenseKey(key);
    return this.data.licenses.find((license) => license.keyHash === hash) ?? null;
  }
}
