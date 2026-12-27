// The hosted Valen service is off by default. Tests of its adapter opt in explicitly.
import { loadConfig as load } from '../../desktop/config.mjs'
import { DEFAULT_VALEN_URL } from '../../desktop/valen-decision.mjs'

export { modelMenu, selectModel } from '../../desktop/config.mjs'
export const loadConfig = (file, env = process.env) => load(file, { VALEN_API_URL: DEFAULT_VALEN_URL, ...env })
