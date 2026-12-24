interface QueryError extends Error {
  query?: unknown;
  code?: unknown;
  table?: unknown;
  constraint?: unknown;
}

/** Errors of Drizzle (with the query) and of PostgreSQL (with a severity). */
const isQueryError = (err: Error) => 'params' in err || 'severity' in err;

function chain(err: unknown): QueryError[] {
  const errors: QueryError[] = [];
  for (let e = err; e instanceof Error && errors.length < 5; e = e.cause) errors.push(e);
  return errors;
}

/**
 * A failed query carries its values in its message, its stack and PostgreSQL's details, and
 * those can be a customer's name, address or answers. Returns an error that is safe to log and
 * to store: the statement with placeholders, the error code and where it happened. Any other
 * error is returned as it is.
 */
export function withoutValues(err: unknown): unknown {
  const errors = chain(err);
  if (!errors.some(isQueryError)) return err;

  const first = <K extends 'query' | 'code' | 'table' | 'constraint'>(key: K) =>
    errors.map((e) => e[key]).find((value) => typeof value === 'string') as string | undefined;
  const where = [first('code'), first('table'), first('constraint')].filter(Boolean).join(', ');
  // A lost connection has no values, but a message worth reading.
  const reason = errors.findLast((e) => !isQueryError(e) && e !== errors[0])?.message;
  const query = first('query');
  const safe = new Error(
    [
      'Database query failed',
      where && ` (${where})`,
      reason && `: ${reason}`,
      query && `\n${query}`,
    ]
      .filter(Boolean)
      .join(''),
  );
  safe.name = 'DatabaseQueryError';

  // Only the frames: the stack starts with the message.
  const { stack, message } = errors[0]!;
  const end = stack?.indexOf(message) ?? -1;
  safe.stack = `${safe.name}: ${safe.message}${end < 0 ? '' : stack!.slice(end + message.length)}`;
  return safe;
}
