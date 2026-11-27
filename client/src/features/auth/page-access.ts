export type AppPage =
  | 'dashboard'
  | 'members'
  | 'check-in'
  | 'payments'
  | 'products'
  | 'promo'
  | 'settings'
  | 'management';

const pageAccess: Record<AppPage, readonly string[]> = {
  dashboard: ['ADMIN', 'MANAGER', 'RECEPTIONIST', 'TRAINER'],
  members: ['ADMIN', 'MANAGER', 'RECEPTIONIST', 'TRAINER'],
  'check-in': ['ADMIN', 'RECEPTIONIST'],
  payments: ['ADMIN', 'MANAGER', 'RECEPTIONIST'],
  products: ['ADMIN', 'MANAGER', 'RECEPTIONIST'],
  promo: ['ADMIN'],
  settings: ['ADMIN', 'MANAGER'],
  management: ['SUPER_ADMIN', 'SUPPORT_AGENT', 'ADMIN'],
};

export function canAccessPage(role: string, page: AppPage): boolean {
  return pageAccess[page].includes(role);
}
