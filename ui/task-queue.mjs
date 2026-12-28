// The list of tasks that run one after another, above the command bar.
const KEEP_FINISHED_MS = 8000
const MARKS = { waiting: '', running: '', done: '✓', missing: '–', skipped: '–', failed: '!', cancelled: '×' }

export function mountTaskQueue(host, { call, copy, translate, onResize, now = globalThis }) {
  let hide
  let expanded = false
  let last = null
  const labels = {
    title: () => copy('Tasks', '任务清单', 'Tareas'),
    clear: () => copy('Cancel the rest', '取消剩余任务', 'Cancelar el resto'),
    remove: () => copy('Remove this task', '移除此任务', 'Quitar esta tarea'),
    next: (goal) => copy('Next: ', '接下来：', 'Siguiente: ') + goal,
    more: () => copy('Show all tasks', '显示全部任务', 'Mostrar todas las tareas'),
    less: () => copy('Show less', '收起', 'Mostrar menos'),
    resume: () => copy('Continue', '继续', 'Continuar'),
    skip: () => copy('Skip it', '跳过', 'Omitir'),
    status: {
      waiting: () => copy('Waiting', '等待中', 'En espera'), running: () => copy('Now', '进行中', 'Ahora'), done: () => copy('Done', '已完成', 'Hecho'),
      missing: () => copy('Not found', '未找到', 'No encontrado'), skipped: () => copy('Skipped', '已跳过', 'Omitida'),
      failed: () => copy('Did not work', '未完成', 'No funcionó'), cancelled: () => copy('Cancelled', '已取消', 'Cancelada'),
    },
    when: {
      found: () => copy('only if found', '仅在找到时', 'solo si se encuentra'),
      missing: () => copy('only if not found', '仅在未找到时', 'solo si no se encuentra'),
    },
    held: {
      condition: () => copy('I could not tell whether it was found. Continue with the next task?', '无法确认是否找到。继续下一个任务吗？', 'No sé si se encontró. ¿Continúo con la siguiente tarea?'),
      failed: () => copy('That task did not work. Continue with the rest?', '该任务未完成。继续其余任务吗？', 'Esa tarea no funcionó. ¿Continúo con el resto?'),
    },
  }

  const element = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props)
    node.append(...children.filter(Boolean))
    return node
  }
  const button = (text, op, data, className = 'outline compactBtn') =>
    element('button', { type: 'button', className, textContent: text, onclick: () => void call(op, data).catch(() => {}) })

  function row(item, next) {
    const label = labels.status[item.status]?.() ?? ''
    const mark = element('span', { className: 'taskMark', textContent: MARKS[item.status] ?? '', title: label })
    mark.setAttribute('role', 'img')
    mark.setAttribute('aria-label', label)
    const goal = element('span', { className: 'taskGoal', textContent: item.goal, dir: 'auto', title: item.goal })
    const text = element('span', { className: 'taskText' }, goal,
      next && element('small', { className: 'taskNext', textContent: labels.next(next.goal), dir: 'auto' }),
      item.when !== 'always' && item.status === 'waiting' && element('small', { textContent: labels.when[item.when]() }),
      ['done', 'missing', 'failed'].includes(item.status) && item.result && element('small', { textContent: translate(item.result), dir: 'auto', title: translate(item.result) }))
    const node = element('li', { className: 'taskRow' }, mark, text)
    node.dataset.status = item.status
    if (item.status === 'waiting') {
      const remove = button('×', 'queueRemove', item.id, 'icon taskRemove')
      remove.title = labels.remove()
      remove.setAttribute('aria-label', labels.remove() + ': ' + item.goal)
      node.append(remove)
    }
    return node
  }

  return {
    update(state) {
      now.clearTimeout(hide)
      last = state
      const items = state?.items ?? []
      if (!state?.active) expanded = false
      if (!items.length) {
        host.hidden = true
        host.replaceChildren()
        return onResize?.()
      }
      const finished = items.filter((item) => !['waiting', 'running'].includes(item.status)).length
      const waiting = items.find((item) => item.status === 'waiting')
      const working = items.some((item) => item.status === 'running')
      // The panel hides whatever is under it from the model, so stay small while it works.
      const compact = working && !state.held && !expanded
      const toggle = working && items.length > 1 && element('button', {
        type: 'button', className: 'outline compactBtn', textContent: compact ? labels.more() : labels.less(),
        onclick: () => {
          expanded = compact
          this.update(last)
        },
      })
      const head = element('div', { className: 'taskHead' },
        element('strong', { textContent: labels.title() }), element('span', { className: 'taskCount', textContent: `${finished}/${items.length}` }),
        toggle, waiting && button(labels.clear(), 'queueClear', undefined))
      host.dataset.compact = compact ? 'yes' : 'no'
      const list = element('ol', { className: 'taskList' }, ...items.map((item) => row(item, compact && item.status === 'running' ? waiting : null)))
      const held = state.held && element('div', { className: 'taskHeld' }, element('p', { textContent: labels.held[state.held.reason]?.() ?? '' }),
        element('div', { className: 'row' }, button(labels.resume(), 'queueResume', undefined, 'solid compactBtn'),
          state.held.reason === 'condition' && button(labels.skip(), 'queueSkip')))
      host.replaceChildren(...[head, list, held].filter(Boolean))
      host.hidden = false
      list.querySelector('[data-status="running"], [data-status="waiting"]')?.scrollIntoView?.({ block: 'nearest' })
      if (!state.active) hide = now.setTimeout(() => {
        host.hidden = true
        onResize?.()
      }, KEEP_FINISHED_MS)
      onResize?.()
    },
  }
}
