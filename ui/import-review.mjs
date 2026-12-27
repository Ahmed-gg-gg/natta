import { renderWorkflowComparison } from './workflow-compare.mjs'
import { reviewImport, importSelection, importSummary } from '../src/workflow-import.mjs'
import { MAX_WORKFLOWS } from '../src/workflows.mjs'
import { lang } from './language.mjs'

const labels = {
  preview: ['Review import', 'Revisar importação', 'Revisar importación', '预览导入', 'راجع الاستيراد'],
  submit: ['Import selection', 'Importar seleção', 'Importar selección', '导入所选', 'استورد المختار'],
  back: ['Edit JSON', 'Editar JSON', 'Editar JSON', '编辑 JSON', 'عدّل JSON'],
  heading: ['Review workflows', 'Revisar fluxos', 'Revisar flujos', '检查工作流', 'راجع المهام'],
  help: [
    'Nothing has been saved. Changes to existing workflows are skipped by default.',
    'Nada foi salvo. Por padrão, os fluxos existentes são preservados.',
    'Nada se ha guardado. Por defecto se mantienen los flujos existentes.',
    '尚未保存。默认跳过对现有工作流的修改。',
    'لسه مفيش حاجة اتحفظت. التغييرات على المهام الموجودة بتتخطى افتراضيًا.',
  ],
  new: ['New', 'Novo', 'Nuevo', '新增', 'جديدة'],
  changed: ['Changed', 'Alterado', 'Modificado', '有变化', 'اتغيرت'],
  same: ['Identical', 'Idêntico', 'Idéntico', '相同', 'زي المحفوظة'],
  ambiguous: [
    'Another workflow has this name. Voice commands may be ambiguous.',
    'Outro fluxo tem esse nome. O comando de voz pode ser ambíguo.',
    'Otro flujo tiene este nombre. El comando de voz puede ser ambiguo.',
    '存在同名工作流，语音指令可能有歧义。',
    'فيه مهمة تانية بنفس الاسم، والأمر الصوتي ممكن يتلخبط.',
  ],
  add: ['Add', 'Adicionar', 'Añadir', '添加', 'ضيف'],
  skip: ['Skip', 'Ignorar', 'Omitir', '跳过', 'عدّي'],
  replace: ['Replace saved version', 'Substituir versão salva', 'Reemplazar versión guardada', '替换已有版本', 'استبدل المحفوظة'],
  copy: ['Save a numbered copy', 'Salvar cópia numerada', 'Guardar copia numerada', '保存带编号的副本', 'احفظ نسخة برقم'],
  details: ['Review steps', 'Conferir etapas', 'Ver pasos', '查看步骤', 'شوف الخطوات'],
  selected: ['Selected', 'Selecionados', 'Seleccionados', '已选择', 'المختار'],
  library: ['After import', 'Após importar', 'Tras importar', '导入后', 'بعد الاستيراد'],
  limit: ['Over the limit by', 'Acima do limite em', 'Exceso sobre el límite', '超出上限', 'زيادة عن الحد بـ'],
  steps: ['Steps', 'Etapas', 'Pasos', '步骤', 'الخطوات'],
  params: ['Parameters', 'Parâmetros', 'Parámetros', '参数', 'البيانات'],
  scope: ['Scope', 'Alcance', 'Ámbito', '范围', 'النطاق'],
  name: ['Name', 'Nome', 'Nombre', '名称', 'الاسم'],
  description: ['Description', 'Descrição', 'Descripción', '说明', 'الوصف'],
  appHint: ['App', 'Aplicativo', 'Aplicación', '应用', 'البرنامج'],
  desktop: ['Desktop', 'Área de trabalho', 'Escritorio', '桌面', 'سطح المكتب'],
  canvas: ['Canvas', 'Tela de prática', 'Lienzo', '画布', 'لوحة التدريب'],
  any: ['Any', 'Qualquer', 'Cualquiera', '不限', 'الاتنين'],
  filter: ['Show', 'Mostrar', 'Mostrar', '显示', 'اعرض'],
  all: ['All', 'Todos', 'Todos', '全部', 'الكل'],
  none: ['No matches', 'Nenhum resultado', 'Sin resultados', '没有匹配项', 'مفيش نتايج'],
  skipAll: ['Skip all', 'Ignorar todos', 'Omitir todos', '全部跳过', 'عدّي الكل'],
  reset: ['Reset choices', 'Restaurar seleção', 'Restablecer selección', '重置选择', 'رجّع الاختيارات'],
  conflict: [
    'Choose a numbered copy or skip duplicate names.',
    'Escolha uma cópia numerada ou ignore os nomes repetidos.',
    'Elige una copia numerada u omite los nombres repetidos.',
    '请选择带编号的副本或跳过重复名称。',
    'اختار نسخة برقم أو عدّي الأسماء المتكررة.',
  ],
  stale: [
    'The library changed. Review the import again.',
    'A biblioteca mudou. Revise a importação novamente.',
    'La biblioteca cambió. Revisa la importación de nuevo.',
    '工作流库已更改，请重新检查导入。',
    'المكتبة اتغيرت. راجع الاستيراد تاني.',
  ],
  invalid: [
    'Check the format, size and unique IDs. Remove sensitive data before importing.',
    'Confira o formato, o tamanho e os IDs únicos. Remova dados sensíveis antes de importar.',
    'Comprueba el formato, tamaño e identificadores únicos. Elimina los datos sensibles.',
    '请检查格式、大小和唯一 ID，并移除敏感数据。',
    'راجع الصيغة والحجم والمعرّفات، وشيل البيانات الحساسة قبل الاستيراد.',
  ],
  failed: [
    'Could not save the selection. Check storage and try again.',
    'Não foi possível salvar. Confira o armazenamento e tente de novo.',
    'No se pudo guardar. Comprueba el almacenamiento e inténtalo de nuevo.',
    '保存失败，请检查存储后重试。',
    'مقدرتش أحفظ. راجع المساحة وجرّب تاني.',
  ],
}

function text(key) {
  return labels[key][['en', 'pt', 'es', 'zh', 'ar'].indexOf(lang)]
}

function element(tag, value, className) {
  const node = document.createElement(tag)
  if (value != null) node.textContent = value
  if (className) node.className = className
  return node
}

function select(keys, title) {
  const node = element('select')
  node.setAttribute('aria-label', title)
  for (const key of keys) node.add(new Option(text(key), key))
  return node
}

function stepDetails(row) {
  const details = element('details')
  details.append(element('summary', text('details')))
  const list = element('ol')
  for (const step of row.next.steps) list.append(element('li', step.name))
  details.append(list)
  return details
}

function rowCard(row, refresh) {
  const card = element('article', null, 'importItem')
  const name = element('bdi', row.next.name)
  const status = element('span', text(row.status), 'wfChip')
  const heading = element('div', null, 'importHeading')
  heading.append(name, status)
  const facts = [text(row.next.scope), text('steps') + ' ' + row.next.steps.length,
    text('params') + ' ' + row.next.params.length]
  card.append(heading, element('p', facts.join(' · '), 'wfMuted'))
  if (row.previous) {
    if (row.changed.includes('name')) card.append(element('bdi', row.previous.name + ' → ' + row.next.name))
    if (row.changed.length) card.append(element('p', text('changed') + ' · ' + row.changed.map(text).join(', ')))
  }
  if (row.ambiguous) card.append(element('p', text('ambiguous'), 'wfWarning'))
  const choices = ['skip']
  if (row.status === 'new') choices.push('add')
  if (row.status === 'changed') choices.push('replace')
  choices.push('copy')
  const decision = select(choices, row.next.name + ' · ' + row.next.id)
  decision.value = row.choice
  decision.onchange = () => {
    row.choice = decision.value
    refresh()
  }
  const details = row.previous ? renderWorkflowComparison(row.previous, row.next) : stepDetails(row)
  card.append(details, decision)
  return { card, decision, row, initial: row.choice }
}

function renderReview(root, review, submit) {
  const title = element('h3', text('heading'))
  title.tabIndex = -1
  const help = element('p', text('help'), 'wfMuted')
  const controls = element('div', null, 'importTools')
  const filter = select(['all', 'new', 'changed', 'same'], text('filter'))
  const clear = element('button', text('skipAll'))
  const reset = element('button', text('reset'))
  clear.type = reset.type = 'button'
  controls.append(filter, clear, reset)
  const cards = element('div', null, 'importRows')
  const empty = element('p', text('none'), 'wfMuted')
  const summary = element('p', null, 'importSummary')
  summary.setAttribute('role', 'status')
  const refresh = () => {
    const plan = importSummary(review)
    const lines = [
      text('selected') + ' ' + plan.selected + '/' + review.rows.length,
      text('library') + ' ' + plan.total + '/' + MAX_WORKFLOWS,
    ]
    if (plan.replace) lines.push(text('replace') + ' × ' + plan.replace)
    if (plan.excess) lines.push(text('limit') + ' ' + plan.excess)
    summary.textContent = lines.join(' · ')
    summary.classList.toggle('wfWarning', Boolean(plan.excess || plan.replace))
    submit.disabled = !plan.selected || Boolean(plan.excess)
  }
  const entries = review.rows.map(row => rowCard(row, refresh))
  for (const { card } of entries) cards.append(card)
  filter.onchange = () => {
    for (const { card, row } of entries) card.hidden = filter.value !== 'all' && row.status !== filter.value
    empty.hidden = entries.some(({ card }) => !card.hidden)
  }
  function setChoices(restore) {
    for (const { decision, row, initial } of entries) {
      decision.value = row.choice = restore ? initial : 'skip'
    }
    refresh()
  }
  clear.onclick = () => setChoices(false)
  reset.onclick = () => setChoices(true)
  empty.hidden = true
  root.replaceChildren(title, help, controls, cards, empty, summary)
  refresh()
  title.focus()
}

export function installImportReview({ area, submit, root, back, load, save, finish, clear, error }) {
  let review
  let generation = 0
  function reset() {
    generation++
    root.inert = false
    back.disabled = false
    review = null
    root.replaceChildren()
    root.hidden = back.hidden = true
    area.hidden = false
    submit.disabled = false
    submit.textContent = text('preview')
  }
  back.textContent = text('back')
  back.onclick = () => {
    clear()
    reset()
    area.focus()
  }
  submit.onclick = async () => {
    if (submit.disabled) return
    const token = ++generation
    const committing = Boolean(review)
    submit.disabled = true
    clear()
    try {
      if (!committing) {
        const raw = area.value
        const library = await load()
        if (generation !== token) return
        if (raw !== area.value) {
          submit.disabled = false
          return
        }
        review = reviewImport(raw, library)
        root.hidden = back.hidden = false
        area.hidden = true
        submit.textContent = text('submit')
        renderReview(root, review, submit)
        return
      }
      const selection = importSelection(review)
      root.inert = true
      back.disabled = true
      const result = await save(selection)
      if (generation !== token) return
      area.value = ''
      reset()
      finish(result)
    } catch (e) {
      if (generation !== token) return
      if (e.message === 'WORKFLOW_IMPORT_NAME') {
        error(text('conflict'))
        submit.disabled = false
        return
      }
      reset()
      error(text(String(e?.message).includes('WORKFLOW_IMPORT_STALE') ? 'stale' : committing ? 'failed' : 'invalid'))
      area.focus()
    } finally {
      if (generation === token) {
        root.inert = false
        back.disabled = false
      }
    }
  }
  reset()
  return reset
}
