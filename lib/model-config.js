// The interview bench runs on two interchangeable OpenRouter text models: Qwen 3.8 Flash
// (the previous default) and DeepSeek V4.1 Flash 1017. Both are text-output models with a
// 1M-token context, so the same prompt and knowledge base fit either. The candidate picks
// one in the model dialog; the choice is not saved with the project.
export const ALLOWED_MODEL_IDS = ['qwen/qwen3.8-flash', 'deepseek/deepseek-v4.1-flash-1017'];
export const DEFAULT_MODEL_ID = 'qwen/qwen3.8-flash';
export const isModelAllowed = (id, allowedModelIds = ALLOWED_MODEL_IDS) => allowedModelIds === null || allowedModelIds.includes(id);
export function defaultModelId(models, allowedModelIds = ALLOWED_MODEL_IDS) {
  const target = models.find(model => model.id === DEFAULT_MODEL_ID && isModelAllowed(model.id, allowedModelIds));
  if (target) return target.id;
  if (allowedModelIds !== null) throw new Error(`The configured model (${DEFAULT_MODEL_ID}) is unavailable. No other model will be selected.`);
  if (!models.length) throw new Error('No supported text models are available.');
  return models[0].id;
}
