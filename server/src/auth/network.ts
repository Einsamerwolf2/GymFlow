import ipaddr from 'ipaddr.js';
import { config } from '../config.js';

const allowedNetworks = config.pinAllowedCidrs.map((cidr) => ipaddr.parseCIDR(cidr));

export function isAllowedPinAddress(address: string | undefined): boolean {
  if (!address) {
    return false;
  }

  try {
    const parsedAddress = ipaddr.process(address);
    return allowedNetworks.some(
      (network) =>
        parsedAddress.kind() === network[0].kind() && parsedAddress.match(network),
    );
  } catch {
    return false;
  }
}

export function isAllowedPinOrigin(origin: string | undefined): boolean {
  if (!origin) {
    return !config.isProduction;
  }
  return config.pinAllowedClientOrigins.includes(origin);
}
