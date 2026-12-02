import { z } from "zod";

export const pageInputSchema = z.object({
	offset: z.coerce.number().int().min(0).max(2_147_483_546).default(0),
	limit: z.coerce.number().int().min(1).max(100).default(30),
});

export const pageSchema = <Item extends z.ZodType>(item: Item) =>
	z.object({ items: z.array(item), nextOffset: z.number().int().nullable() });
