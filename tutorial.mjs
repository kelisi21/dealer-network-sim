export const LESSONS = [
  { title: '先开门', text: '选个店址和接待能力，点「开始营业」。开门后，时间会自动走，店员也会自己接待和修车。', button: '找开业按钮' },
  { title: '回应顾客的需求', text: '看看顾客想了解什么，再点订单里的绿色按钮安排讲解。试驾时间统一在上方预约表调整。', button: '找一位顾客' },
  { title: '亲手安排维修台', text: '选一辆车，点「安排到这台」。等车辆到店、零件备齐，技师就会开工。', button: '找维修台' },
  { title: '确认零件库存', text: '打开零件库看看还有多少货。缺件时先看在途安排，再比较送件费用和预计取车时间。', button: '打开零件库' },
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
