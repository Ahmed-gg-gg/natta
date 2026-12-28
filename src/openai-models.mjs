// Presets support image input and JSON output on the OpenAI Responses API.
export const DEFAULT_OPENAI_MODEL = 'gpt-6.1-terra'
export const OPENAI_MODELS = [DEFAULT_OPENAI_MODEL, 'gpt-6-luna', 'gpt-6.2-sol']

// OpenRouter IDs that accept images. The planner's 0..1000 coordinates are what Gemini uses
// natively. The second and third cost less, and the last one is free with a daily limit.
export const DEFAULT_OPENROUTER_MODEL = 'google/gemini-helium'
export const OPENROUTER_MODELS = [DEFAULT_OPENROUTER_MODEL, 'google/gemini-3.8-flash', 'anthropic/claude-haiku-5.5', 'google/gemma-4-31b-it:free']

// Codex CLI supplies the actual choices per model. Older versions may omit them.
export function isCodexEffort(value) {
  return typeof value === 'string' && /^[a-z][a-z0-9_-]{0,31}$/.test(value)
}

export function codexEffortFor(model, preferred = 'low') {
  const levels = model?.efforts
  if (!levels?.length || levels.includes(preferred)) return preferred
  return levels.includes(model.defaultEffort) ? model.defaultEffort : levels[0]
}
