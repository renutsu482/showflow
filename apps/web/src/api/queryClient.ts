import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';

import { ApiError } from './client';

export const meKey = ['me'] as const;

/** A 401 anywhere means the session ended: forget the user, the guard redirects. */
function onError(client: () => QueryClient) {
  return (err: unknown) => {
    if (err instanceof ApiError && err.status === 401 && err.code === 'unauthorized') {
      client().setQueryData(meKey, null);
    }
  };
}

export function createQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: onError(() => client) }),
    mutationCache: new MutationCache({ onError: onError(() => client) }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        // Client errors will not fix themselves; retry only network and server errors.
        retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
      },
    },
  });
  return client;
}
