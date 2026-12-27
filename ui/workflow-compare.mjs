import { actionKindLabel } from '../src/activity.mjs'
import { lang } from './language.mjs'
import { compareWorkflows } from './workflow-compare-plan.mjs'

const labels = {
  details: ['Compare versions', 'Comparar versões', 'Comparar versiones', '比较版本', 'قارن النسختين'],
  invalid: ['Cannot compare these workflows', 'Não foi possível comparar os fluxos', 'No se pueden comparar los flujos', '无法比较工作流', 'مش قادر أقارن المهمتين'],
  identical: ['No changes', 'Sem alterações', 'Sin cambios', '无更改', 'مفيش تغييرات'],
  before: ['Saved', 'Salvo', 'Guardado', '已保存', 'المحفوظة'],
  after: ['Incoming', 'Importado', 'Importado', '待导入', 'الجديدة'],
  hidden: ['Hidden', 'Oculto', 'Oculto', '已隐藏', 'مخفي'],
  added: ['Added', 'Adicionadas', 'Añadidas', '新增', 'اتضاف'],
  removed: ['Removed', 'Removidas', 'Eliminadas', '移除', 'اتشال'],
  changed: ['Changed', 'Alteradas', 'Modificadas', '修改', 'اتغير'],
  unchanged: ['Unchanged', 'Sem alteração', 'Sin cambios', '未变', 'زي ما هو'],
  steps: ['Steps', 'Etapas', 'Pasos', '步骤', 'الخطوات'],
  params: ['Parameters', 'Parâmetros', 'Parámetros', '参数', 'البيانات'],
  defaults: ['Defaults changed', 'Padrões alterados', 'Valores predeterminados modificados', '默认值更改', 'قيم افتراضية اتغيرت'],
  labels: ['Labels changed', 'Rótulos alterados', 'Etiquetas modificadas', '标签更改', 'أسماء اتغيرت'],
  required: ['Now required', 'Agora obrigatórios', 'Ahora obligatorios', '变为必填', 'بقت مطلوبة'],
  optional: ['Now optional', 'Agora opcionais', 'Ahora opcionales', '变为可选', 'بقت اختيارية'],
  scope: ['Scope', 'Alcance', 'Ámbito', '范围', 'النطاق'],
  canvas: ['Practice canvas', 'Tela de prática', 'Lienzo de práctica', '练习画布', 'لوحة التدريب'],
  desktop: ['Desktop', 'Área de trabalho', 'Escritorio', '桌面', 'سطح المكتب'],
  any: ['Any', 'Qualquer', 'Cualquiera', '不限', 'الاتنين'],
  name: ['Name', 'Nome', 'Nombre', '名称', 'الاسم'],
  description: ['Description', 'Descrição', 'Descripción', '说明', 'الوصف'],
  appHint: ['App', 'Aplicativo', 'Aplicación', '应用', 'البرنامج'],
  target: ['Target', 'Alvo', 'Objetivo', '目标', 'المكان'],
  role: ['Role', 'Função', 'Función', '角色', 'النوع'],
  context: ['Context', 'Contexto', 'Contexto', '上下文', 'السياق'],
  canvasTarget: ['Canvas target', 'Alvo na tela', 'Objetivo del lienzo', '画布目标', 'المكان على اللوحة'],
  relativePos: ['Position', 'Posição', 'Posición', '位置', 'الموضع'],
  relativeEnd: ['End position', 'Posição final', 'Posición final', '终点', 'موضع النهاية'],
  text: ['Text', 'Texto', 'Texto', '文本', 'النص'],
  key: ['Key', 'Tecla', 'Tecla', '按键', 'الزرار'],
  dx: ['Horizontal scroll', 'Rolagem horizontal', 'Desplazamiento horizontal', '水平滚动', 'تمرير بالعرض'],
  dy: ['Vertical scroll', 'Rolagem vertical', 'Desplazamiento vertical', '垂直滚动', 'تمرير بالطول'],
  ms: ['Wait (ms)', 'Espera (ms)', 'Espera (ms)', '等待（毫秒）', 'انتظار (ms)'],
  label: ['Label', 'Rótulo', 'Etiqueta', '标签', 'الاسم الظاهر'],
  color: ['Color', 'Cor', 'Color', '颜色', 'اللون'],
  shape: ['Shape', 'Forma', 'Forma', '形状', 'الشكل'],
  width: ['Width', 'Largura', 'Ancho', '宽度', 'العرض'],
  height: ['Height', 'Altura', 'Alto', '高度', 'الارتفاع'],
  expectedEffect: ['Expected effect', 'Efeito esperado', 'Efecto esperado', '预期效果', 'النتيجة المتوقعة'],
  note: ['Note', 'Nota', 'Nota', '备注', 'ملحوظة'],
  recipient: ['Recipient', 'Destinatário', 'Destinatario', '收件人', 'المستلم'],
  message: ['Message', 'Mensagem', 'Mensaje', '消息', 'الرسالة'],
}
const locale = ['en', 'pt', 'es', 'zh', 'ar'].indexOf(lang)
const label = key => labels[key][locale]

function element(tag, text) {
  const node = document.createElement(tag)
  if (text != null) node.textContent = text
  return node
}

function display(value) {
  if (value === null) return '—'
  if (typeof value === 'string') return label(value)
  if (Array.isArray(value)) return value.join(', ')
  return String(value)
}

function fieldList(changes) {
  const list = element('dl')
  for (const { field, before, after } of changes) {
    const term = element('dt', label(field))
    if (field === 'scope') term.className = 'wfCompareScope'
    const values = element('dd')
    if (before === 'hidden' && after === 'hidden') {
      values.textContent = label('hidden')
    } else {
      values.append(element('del', display(before)), ' → ', element('ins', display(after)))
    }
    list.append(term, values)
  }
  return list
}

function summary(counts) {
  return Object.entries(counts).filter(([, count]) => count)
    .map(([kind, count]) => label(kind) + ' ' + count).join(' · ')
}

function stepList(steps) {
  const list = element('ol')
  for (const step of steps) {
    if (step.kind === 'unchanged') continue
    const row = element('li')
    row.dataset.kind = step.kind
    const position = (step.from ?? '—') + ' → ' + (step.to ?? '—')
    const action = actionKindLabel(step.action, lang)
    row.append(element('strong', position + ' · ' + action), ' · ', label(step.kind))
    if (step.fields.length) row.append(fieldList(step.fields))
    list.append(row)
  }
  return list
}

export function renderWorkflowComparison(previous, next) {
  const comparison = compareWorkflows(previous, next)
  if (comparison.invalid) return element('p', label('invalid'))
  if (comparison.identical) return element('p', label('identical'))

  const details = element('details')
  details.className = 'wfCompare'
  details.append(element('summary', label('details')))
  const { metadata, params, steps, counts } = comparison
  if (metadata.some(change => change.field === 'scope') || counts.removed) details.open = true
  details.append(element('p', label('before') + ' → ' + label('after')))
  if (metadata.length) details.append(fieldList(metadata))
  const parameterChanges = summary(params)
  if (parameterChanges) details.append(element('p', label('params') + ' · ' + parameterChanges))
  details.append(element('p', label('steps') + ' · ' + summary(counts)))
  if (counts.added || counts.changed || counts.removed) details.append(stepList(steps))
  return details
}
