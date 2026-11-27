export function canUseReceptionistPin(): boolean {
  return (
    import.meta.env.DEV ||
    (import.meta.env.VITE_GYMFLOW_CLIENT_MODE === 'reception' &&
      typeof window !== 'undefined' &&
      window.location.protocol === 'gymflow:')
  );
}
