import { randomUUID } from 'node:crypto';
import { isGymSlug, isInstallationId } from './store.mjs';

export const autoLifetimeSeconds = 15 * 60;
export const approvedLifetimeSeconds = 60 * 60;
const failureWindowMs = 60 * 60 * 1000;
const maxFailuresPerLicense = 5;
const maxIssuancesPerInstallationPerDay = 3;

function deny(reason) {
  return { status: 'denied', reason };
}

function licenseUsable(license, now) {
  return (
    !license.revoked &&
    (license.expiresAt === null || new Date(license.expiresAt) > now)
  );
}

function recentFailures(license, now) {
  license.failures = license.failures.filter(
    (at) => now.getTime() - at < failureWindowMs,
  );
  return license.failures.length;
}

function issue(store, signer, license, installationId, lifetimeSeconds, now) {
  const dayAgo = now.getTime() - 24 * 60 * 60 * 1000;
  const entry = license.installations.find((item) => item.id === installationId);
  const recent = (entry?.issuedAt ?? []).filter((at) => at > dayAgo);
  if (recent.length >= maxIssuancesPerInstallationPerDay) {
    return deny('Daily issuance limit reached for this installation.');
  }
  const code = signer({
    installationId,
    gymSlug: license.gymSlug,
    lifetimeSeconds,
    now,
  });
  if (entry) {
    entry.issuedAt = [...recent, now.getTime()];
  } else {
    license.installations.push({ id: installationId, issuedAt: [now.getTime()] });
  }
  store.log('code.issued', {
    licenseId: license.id,
    installationId,
    lifetimeSeconds,
  });
  return { status: 'issued', code };
}

export function requestActivation({ store, signer, licenseKey, installationId, now = new Date(), client = '' }) {
  if (typeof licenseKey !== 'string' || !isInstallationId(installationId)) {
    return deny('Invalid request.');
  }
  const license = store.findLicenseByKey(licenseKey);
  if (!license || !licenseUsable(license, now) || !isGymSlug(license.gymSlug)) {
    store.log('request.rejected', { installationId, client });
    store.save();
    return deny('Invalid or expired license.');
  }
  const id = installationId.toLowerCase();
  if (recentFailures(license, now) >= maxFailuresPerLicense) {
    store.log('license.locked', { licenseId: license.id, client });
    store.save();
    return { status: 'locked', reason: 'Too many failed attempts. Try again later.' };
  }
  const known = license.installations.some((item) => item.id === id);
  if (!known && license.installations.length >= license.maxInstallations) {
    license.failures.push(now.getTime());
    store.log('request.limit', { licenseId: license.id, installationId: id, client });
    store.save();
    return deny('This license has no installations left.');
  }

  if (license.mode === 'manual') {
    let request = store.data.requests.find(
      (item) =>
        item.licenseId === license.id &&
        item.installationId === id &&
        item.status === 'pending',
    );
    if (!request) {
      request = {
        id: randomUUID(),
        licenseId: license.id,
        installationId: id,
        gymSlug: license.gymSlug,
        status: 'pending',
        client,
        createdAt: now.toISOString(),
      };
      store.data.requests.push(request);
      store.log('request.pending', { requestId: request.id, licenseId: license.id });
    }
    store.save();
    return { status: 'pending', requestId: request.id };
  }

  const result = issue(store, signer, license, id, autoLifetimeSeconds, now);
  store.save();
  return result;
}

export function approveRequest({ store, signer, requestId, now = new Date() }) {
  const request = store.data.requests.find((item) => item.id === requestId);
  if (!request || request.status !== 'pending') {
    return deny('Request not found or not pending.');
  }
  const license = store.data.licenses.find((item) => item.id === request.licenseId);
  if (!license || !licenseUsable(license, now)) {
    return deny('License is no longer valid.');
  }
  const result = issue(
    store,
    signer,
    license,
    request.installationId,
    approvedLifetimeSeconds,
    now,
  );
  if (result.status === 'issued') {
    request.status = 'approved';
    request.code = result.code;
    request.decidedAt = now.toISOString();
  }
  store.save();
  return result;
}

export function denyRequest({ store, requestId, now = new Date() }) {
  const request = store.data.requests.find((item) => item.id === requestId);
  if (!request || request.status !== 'pending') {
    return false;
  }
  request.status = 'denied';
  request.decidedAt = now.toISOString();
  store.log('request.denied', { requestId });
  store.save();
  return true;
}

// The approved code can be collected only once, and only with the license key.
export function pollRequest({ store, requestId, licenseKey }) {
  const license = typeof licenseKey === 'string' ? store.findLicenseByKey(licenseKey) : null;
  const request = store.data.requests.find((item) => item.id === requestId);
  if (!license || !request || request.licenseId !== license.id) {
    return deny('Request not found.');
  }
  if (request.status === 'approved' && request.code) {
    const code = request.code;
    delete request.code;
    request.status = 'delivered';
    store.log('code.delivered', { requestId });
    store.save();
    return { status: 'issued', code };
  }
  return { status: request.status === 'pending' ? 'pending' : 'denied', requestId };
}
