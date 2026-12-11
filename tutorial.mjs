export const LESSONS = [
  { title: '先开门', text: '选个店址和接待能力，点「开始营业」。开门后，时间会自动走，店员也会自己接待和修车。', button: '找开业按钮' },
  { title: '看看顾客怎么试驾', text: '点展厅里的「看车试驾」，再点顾客，就能选他来试开车的时间。你不选时，店员会按空闲时段安排。', button: '打开看车试驾' },
  { title: '找一张维修台', text: '点维修台能看到哪辆车在修。空台还可以排一辆车，车到了且零件齐了，技师才会开工。', button: '看看维修台' },
  { title: '缺零件时去哪找', text: '点「零件库」看店里有什么。遇到标着「缺零件」的车，点它就能比较从别店送来或向仓库订的时间和费用。', button: '打开零件库' },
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
