import { useSyncExternalStore } from 'react';

/** Wide enough for a list and an open record next to each other. */
const query = () => window.matchMedia('(min-width: 1200px)');

const subscribe = (onChange: () => void) => {
  const media = query();
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
};

export const useWide = () => useSyncExternalStore(subscribe, () => query().matches);
