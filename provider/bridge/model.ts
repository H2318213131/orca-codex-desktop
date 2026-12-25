import * as z from "zod";
const lazyZodSchema = z.lazy;
const name = lazyZodSchema(() => z.string().min(1).max(256));
export const nextTurnSettings = lazyZodSchema(() =>
  z.object({
    interactionMode: z.enum(["default", "plan"]).optional(),
    serviceTier: name.optional(),
    personality: z.enum(["friendly", "pragmatic", "none"]).optional(),
  }),
);
export type NextTurnSettings = z.infer<typeof nextTurnSettings>;
export const localCodexModels = lazyZodSchema(() =>
  z
    .array(
      z.object({
        model: name,
        modes: z.array(z.enum(["default", "plan"])).optional(),
        tiers: z
          .array(
            z.object({ value: name, label: name, description: z.string().max(1024).optional() }),
          )
          .optional(),
        supportsPersonality: z.boolean().optional(),
        label: z.string().max(512),
        efforts: z.array(name).max(32),
        defaultEffort: name.nullable(),
      }),
    )
    .max(512),
);
export const modelChange = lazyZodSchema(() =>
  z.strictObject({
    id: z.uuid(),
    option: z.enum(["model", "effort", "serviceTier", "personality", "interactionMode"]),
    previousValue: name.nullable().optional(),
    value: name,
    previousModel: name.nullable(),
    previousEffort: name.nullable(),
  }),
);
export const modelSelection = lazyZodSchema(() =>
  z.object({
    model: name,
    effort: name.nullable(),
    settings: nextTurnSettings.optional(),
  }),
);
export type LocalCodexModels = z.infer<typeof localCodexModels>;
export type ModelChange = z.infer<typeof modelChange>;
export type ModelSelection = z.infer<typeof modelSelection>;
export function resolveModelChange(
  models: LocalCodexModels,
  change: ModelChange,
): ModelSelection | null {
  const model = models.find(
    (row) => row.model === (change.option === "model" ? change.value : change.previousModel),
  );
  if (!model) {
    return null;
  }
  if (change.option !== "model" && change.option !== "effort") {
    const settings = nextTurnSettings.safeParse({ [change.option]: change.value });
    if (!settings.success || !change.previousValue) {
      return null;
    }
    const valid =
      change.option === "interactionMode"
        ? model.modes?.some((mode) => mode === change.value)
        : change.option === "personality"
          ? model.supportsPersonality
          : model.tiers?.length &&
            (change.value === "default" || model.tiers.some((tier) => tier.value === change.value));
    return valid
      ? { model: model.model, effort: change.previousEffort, settings: settings.data }
      : null;
  }
  if (change.option === "effort") {
    return model.efforts.includes(change.value)
      ? { model: model.model, effort: change.value }
      : null;
  }
  const effort =
    change.previousEffort && model.efforts.includes(change.previousEffort)
      ? change.previousEffort
      : model.defaultEffort;
  if (model.efforts.length && (!effort || !model.efforts.includes(effort))) {
    return null;
  }
  return { model: model.model, effort };
}
