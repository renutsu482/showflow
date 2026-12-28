import type { FormField } from '@showflow/shared/constants';

/** Values of the hidden fields whose parameter is in the address of the page. */
export const hiddenValues = (
  fields: FormField[],
  params: Record<string, string>,
): Record<string, string> =>
  Object.fromEntries(
    fields.flatMap(({ id, param }) =>
      param !== undefined && Object.hasOwn(params, param) ? [[id, params[param]!]] : [],
    ),
  );
