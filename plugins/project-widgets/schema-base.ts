import { z } from "zod";

/** Schema pieces shared by widget.ts and the kind schemas in kinds/ (kept apart so neither imports the other). */
export const TONES = ["neutral", "good", "warn", "bad", "info"] as const;
export type Tone = (typeof TONES)[number];

/** Widget id: a short slug, unique within its project. */
export const WIDGET_ID = /^[a-z0-9][a-z0-9_-]{0,47}$/;
/** Renderer name for `custom` widgets: a short slug. */
export const RENDERER_ID = /^[a-z0-9][a-z0-9_-]{0,47}$/;
/** Project scope: a bb project id, or "*" for every project. */
export const ALL_PROJECTS = "*";

export const tone = z.enum(TONES);
export const text = (max: number) => z.string().max(max);
/** A line between items, with an optional small heading for the group under it. */
export const separator = z.object({ separator: z.literal(true), label: text(80).optional() }).strict();
export type Separator = z.infer<typeof separator>;
export const items = <T extends z.ZodType>(item: T) => z.object({ items: z.array(z.union([separator, item])).max(50) }).strict();

export const isSeparator = (item: object): item is Separator => "separator" in item;

/** A call into bb by name: `sdk.<area>.<method>`, `rpc.<pluginId>.<method>`, `navigate.<method>` or `composer.<method>`. */
export const CALL = /^(?:shell\.run|(?:sdk|rpc|navigate|composer)\.[A-Za-z0-9_][A-Za-z0-9_.-]*)$/;

/**
 * What a click does: steps that call bb's public surfaces in order (see actions.ts). Strings in
 * `args` take `{{templates}}`: row, widget, project, source, value, prev, steps[i].
 */
export const actionSchema = z
  .object({
    /** Header button text; on a row, what hovering it says. */
    label: text(60).optional(),
    /** Asked before the first step runs. */
    confirm: text(200).optional(),
    steps: z.array(z.object({ call: z.string().regex(CALL).max(200), args: z.unknown().optional() }).strict()).min(1).max(8),
  })
  .strict();
export type Action = z.infer<typeof actionSchema>;
/** A button in the widget's header. */
export const widgetActionSchema = actionSchema.extend({ label: text(40).min(1) }).strict();
export type WidgetAction = z.infer<typeof widgetActionSchema>;
