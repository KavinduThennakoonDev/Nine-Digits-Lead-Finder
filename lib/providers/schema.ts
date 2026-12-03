import { z } from "zod";

/** A text field that providers occasionally send as a number (a shop named "7", a numeric house name). */
export const text = z.union([z.string(), z.number()]).transform(String);

/**
 * An array of provider records in which a malformed record is skipped instead of
 * failing the whole response. `total` is the raw count, which pagination and
 * credit accounting must use (skipped records still cost and still fill a page).
 */
export function lenientArray<T extends z.ZodType>(item: T) {
  return z
    .array(z.unknown())
    .default([])
    .transform((raw) => ({
      total: raw.length,
      items: raw.flatMap((r) => {
        const parsed = item.safeParse(r);
        return parsed.success ? [parsed.data as z.output<T>] : [];
      }),
    }));
}
