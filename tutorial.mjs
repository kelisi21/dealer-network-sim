export const LESSONS = [
  { title: '先开门', text: '选个店址和接待能力，点「开始营业」。开门后，时间会自动走，店员也会自己接待和修车。', button: '找开业按钮' },
  { title: '看看顾客怎么试驾', text: '点展厅查看顾客进度。到「预约表」可以选试驾时间，店员也会按空闲时段安排。', button: '打开看车试驾' },
  { title: '找一张维修台', text: '点维修台能看到哪辆车在修。空台还可以排一辆车，车到了且零件齐了，技师才会开工。', button: '看看维修台' },
  { title: '缺零件时去哪找', text: '打开「零件库」查看库存。需要零件的车也在这里，可以比较送到时间和费用，再安排送件。', button: '打开零件库' },
]

const key = 'my-dealership-tutorial'

export function readLesson(opened) {
  let saved
  try { saved = localStorage.getItem(key) } catch {}
  if (saved === 'finished') return null
  if (!opened) return 0
  if (saved == null) return null
  const step = Number(saved)
  return Number.isInteger(step) && step >= 0 && step < LESSONS.length ? Math.max(1, step) : null
}

export function saveLesson(step) {
  try { localStorage.setItem(key, step === null ? 'finished' : String(step)) } catch {}
}
