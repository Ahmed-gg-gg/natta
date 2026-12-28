// Lets the task engine plan with whichever connected model answers first.
import { parseResult } from '../src/actions.mjs'
import { BrainError } from './brain.mjs'
import { plannerInstructions, requestText, withScreenshotCoordinates } from './vision.mjs'

// The engine shows error text to the person. The interface turns these into plain Arabic.
export const brainFailure = (error) => Object.assign(Error('natta:' + error.code), {
  name: 'BrainFailure', code: error.code, failures: error.failures ?? [], cause: error,
})

export async function planWithBrain({ brain }, task, image, signal) {
  signal?.throwIfAborted()
  const { axContext } = task
  if (axContext && (!axContext.active || axContext.consumed)) throw Error('无障碍观测已失效')
  const quick = Boolean(task.reviewing || task.verifyingGoal)
  try {
    const { value } = await brain.ask({
      system: withScreenshotCoordinates(plannerInstructions(task), task.screenshotSize),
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
