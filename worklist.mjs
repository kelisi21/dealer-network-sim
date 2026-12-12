import {
  canGuide, earlyArrival, incomingPart, invitation, jobStatus, jobTitle, moment, needsPart,
  partOptions, queueInfo, shopUpgrade, vehicleOffer,
} from './game.mjs?v=15'
import { VEHICLES } from './vehicles.mjs?v=4'
import { customerNeed } from './career.mjs?v=1'

export const SHOP_TYPES = { hub: '全功能店', retail: '零售中心', service: '服务中心' }
export const TASK_STATES = { decision: '待决定', improve: '可优化', scheduled: '已安排', active: '办理中' }

export function jobLocation(job) {
  if (job.stage === 'test') return 'trial'
  if (job.stage === 'repair') return 'pickup'
  if (job.stage === 'intake' || job.stage === 'delivery') return job.stage
  return 'showroom'
}

export function jobTask(state, job) {
  const base = { shop: job.shop, job: job.id, key: 'job:' + job.id, title: job.customer + ' · ' + jobTitle(job) }
  const status = jobStatus(state,job)
  const batch = incomingPart(state,job)
  if (needsPart(state,job)) return { ...base, kind:'decision', key:'parts:' + job.id, detail:'没有可用零件，请选送件方式' }
  if (batch || job.eta !== null) {
    const earlier = batch && partOptions(state,job).some(option => !option.shortfall)
    return { ...base, kind:earlier?'improve':'scheduled', key:'parts:' + job.id,
      detail:moment(job.eta ?? batch.eta) + ' 到货' + (earlier?'，可提前调件':'，无需再买') }
  }
  if (job.stage === 'delivery' && job.until === null && !state.vehicles[job.vehicle]) {
    const { arrival, shortfall } = vehicleOffer(state,job.vehicle)
    if (arrival) return { ...base, kind:'scheduled', detail:moment(arrival.eta) + ' 新车到店' }
    const waits = job.ready > state.tick && state.policies.replenish && !shortfall
    return { ...base, kind:waits?'improve':'decision', key:'garage:' + job.vehicle,
      detail:shortfall?'资金不足，查看进车预算':waits?'可提前备车':'缺车，请到车库安排进车' }
  }
  if (earlyArrival(state,job)) return { ...base, kind:'improve', detail:'顾客提前到了，可用空位马上接待' }
  if (canGuide(job) && job.ready <= state.tick + 1) {
    return { ...base, kind:'improve', detail:customerNeed(job).action }
  }
  return { ...base, kind:job.until === null?'scheduled':'active', detail:status }
}

export function worklist(state) {
  const tasks = state.jobs.filter(j => j.completed === null).map(j => jobTask(state,j))
  for (const shop of Object.keys(state.stores)) {
    if (shop==='hub') {
      const wanted = state.jobs.find(job => job.stage==='contract' && job.completed===null &&
        !state.vehicles[job.vehicle] && !vehicleOffer(state,job.vehicle).arrival)
      const recentlySold = state.jobs.find(job => job.stage==='delivery' && job.completed!==null &&
        !state.vehicles[job.vehicle] && !vehicleOffer(state,job.vehicle).arrival &&
        !state.jobs.some(other=>other.vehicle===job.vehicle && other.stage==='delivery' && other.completed===null))
      const car = wanted ?? recentlySold
      if (car) tasks.push({ shop, kind:'improve', key:'garage:'+car.vehicle, title:VEHICLES[car.vehicle].name + ' 暂无库存',
        detail:wanted?'顾客正在确认订单，可提前进车':'刚有顾客提车，可提前备货' })
    }
    const extra = invitation(state,shop)
    if (extra) tasks.push({ shop, key:'invite', kind:'improve', title:'邀约下午看车',
      detail:VEHICLES[extra.vehicle].name + ' · ' + (extra.crowded?'已有顾客排队':'可增加一次到店机会') })
    for (const resource of ['sales','repair','intake','delivery']) {
      const option = shopUpgrade(state,shop,resource)
      if (!option?.increase) continue
      const { queued, blocked, waited } = queueInfo(state,shop,resource)
      if (queued > blocked || waited >= 2) tasks.push({ shop, kind:'improve', key:'upgrade:' + resource,
        title:option.area + '出现排队', detail:'比较新增' + option.unit + '前后的等待时间' })
    }
  }
  const order = Object.keys(TASK_STATES)
  return tasks.sort((a,b) => order.indexOf(a.kind) - order.indexOf(b.kind))
}

export function taskButton(item, showShop = false) {
  return `<button type="button" class="task-row" data-task="${item.key}" data-shop="${item.shop}"
    ${item.job ? 'data-job="' + item.job + '"' : ''}>
    <span class="task-state ${item.kind}">${TASK_STATES[item.kind]}</span>
    <span><b>${item.title}</b><small>${showShop?SHOP_TYPES[item.shop]+' · ':''}${item.detail}</small></span>
  </button>`
}

export function worklistMarkup(tasks) {
  if (!tasks.length) return '<p class="quiet">店员已处理完当前业务，新预约会自动出现。</p>'
  return Object.entries(TASK_STATES).map(([kind,label]) => {
    const rows = tasks.filter(item => item.kind === kind)
    return rows.length ? `<section class="task-group"><h3>${label} · ${rows.length}</h3>${rows.map(t=>taskButton(t,true)).join('')}</section>` : ''
  }).join('')
}
