import { z } from "zod";
import { pageInputSchema } from "./pagination";
export { pageSchema as notePage } from "./pagination";

export const noteIdSchema = z.guid();
export const linkKindSchema = z.enum(["article", "board", "source"]);
export const noteTargetSchema = z.object({ kind: linkKindSchema, id: noteIdSchema });
export const noteLinkSchema = noteTargetSchema.extend({ label: z.string() });
export const listNotesSchema = pageInputSchema.extend({
	q: z.string().max(500).default(""),
	target: noteTargetSchema.optional(),
});
export const targetSearchSchema = pageInputSchema.extend({
	kind: linkKindSchema,
	q: z.string().max(500).default(""),
});
const title = z.string().max(500);
const body = z.string().max(1_000_000);
const revision = z.number().int().positive().max(2_147_483_647);
const label = z.string().trim().min(1).max(500);
const zone = z
	.string()
	.max(100)
	.refine((value) => {
		try {
			new Intl.DateTimeFormat("en", { timeZone: value });
			return true;
		} catch {
			return false;
		}
	}, "Use an IANA time zone, such as Europe/Madrid.");
export const createNoteSchema = z.object({
	title: title.default(""),
	body: body.default(""),
	links: z.array(noteTargetSchema).max(100).default([]),
});
export const editNoteSchema = z
	.object({
		revision,
		title: title.optional(),
		body: body.optional(),
	})
	.refine(
		(value) => value.title !== undefined || value.body !== undefined,
		"Provide a title or body.",
	);
export const noteActionSchema = z.discriminatedUnion("action", [
	z.object({ action: z.literal("link"), target: noteTargetSchema }),
	z.object({ action: z.literal("unlink"), target: noteTargetSchema }),
	z.object({ action: z.literal("addDaily"), label, timeZone: zone }),
	z.object({ action: z.literal("renameDaily"), taskId: noteIdSchema, label }),
	z.object({ action: z.literal("removeDaily"), taskId: noteIdSchema }),
	z.object({
		action: z.literal("setDaily"),
		taskId: noteIdSchema,
		day: z.iso.date(),
		completed: z.boolean(),
	}),
]);
export const dailyTaskSchema = z.object({
	id: noteIdSchema,
	noteId: noteIdSchema,
	noteTitle: z.string(),
	label: z.string(),
	timeZone: z.string(),
	day: z.iso.date(),
	nextDayAt: z.string(),
	completed: z.boolean(),
});
export const noteRecordSchema = z.object({
	id: noteIdSchema,
	title: z.string(),
	body: z.string(),
	revision,
	quickArticleId: noteIdSchema.nullable(),
	createdAt: z.string(),
	updatedAt: z.string(),
});
export const noteSummarySchema = noteRecordSchema
	.omit({ body: true })
	.extend({ excerpt: z.string() });
export const noteDetailSchema = noteRecordSchema.extend({
	links: z.array(noteLinkSchema),
	tasks: z.array(dailyTaskSchema),
});
export type NoteRecord = z.infer<typeof noteRecordSchema>;
export type NoteDetail = z.infer<typeof noteDetailSchema>;
export type NoteTarget = z.infer<typeof noteTargetSchema>;
export type NoteLink = z.infer<typeof noteLinkSchema>;
export type DailyTask = z.infer<typeof dailyTaskSchema>;
export type CreateNoteInput = z.input<typeof createNoteSchema>;
export type EditNoteInput = z.infer<typeof editNoteSchema>;
export type NoteAction = z.infer<typeof noteActionSchema>;
export const noteReceiptSchema = noteRecordSchema.pick({
	id: true,
	revision: true,
	updatedAt: true,
});
