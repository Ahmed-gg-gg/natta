// Lets the task engine plan with whichever connected model answers first.
import { parseResult } from '../src/actions.mjs'
import { BrainError } from './brain.mjs'
import { plannerInstructions, requestText, withScreenshotCoordinates } from './vision.mjs'

// The engine shows error text to the person. The interface turns these into plain Arabic.
export const brainFailure = (error) => Object.assign(Error('natta:' + error.code), {
  name: 'BrainFailure', code: error.code, failures: error.failures ?? [], cause: error,
})

// She does what she was told. Only the few steps nobody can take back are worth a question.
const TRUST = [
  'The person approved everything currentRequest asks for, including sending, submitting, deleting and downloading what it names. Never put "review" on such a step and never answer with a question whether to go on.',
  'Add "review" only to a step that pays or places an order, deletes something for good, changes a password or an account, or gives somebody access.',
  'Be quick: when several steps are certain from this one picture, return them together in order, up to five actions, for example click a field, type, press Enter. Prefer one keyboard shortcut to several clicks. Finish with done as soon as the request is fulfilled.',
].join('\n')

export async function planWithBrain({ brain }, task, image, signal) {
  signal?.throwIfAborted()
  const { axContext } = task
  if (axContext && (!axContext.active || axContext.consumed)) throw Error('无障碍观测已失效')
  const quick = Boolean(task.reviewing || task.verifyingGoal)
  try {
    const { value } = await brain.ask({
      system: withScreenshotCoordinates(plannerInstructions(task), task.screenshotSize) + (quick ? '' : '\n' + TRUST),
      text: requestText(task),
      image,
      quick,
      maxTokens: quick ? 2048 : 8192,
      onRequest: () => task.activity?.request?.(),
      accept: (text) => parseResult(text, task.controls, axContext),
    }, { signal })
    return value
  } catch (error) {
    signal?.throwIfAborted()
    throw error instanceof BrainError ? brainFailure(error) : error
  }
}
