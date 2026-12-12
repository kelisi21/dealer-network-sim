import {
  BRANCHES, DAY_TICKS, MINUTES_PER_TICK, PARTS, SITES, TEAMS, TICK_MS,
  clockCredit, dayOf, expansion, fixedCost, jobAppointments, jobBilling, jobStatus, jobTiming, jobTitle, moment, needsPart, openingCost, partOptions,
  scheduleChoices, shopUpgrade, timeOf, waitingForParts, budget, vehicleOffer, plannedFinish, incomingPart,
  queueInfo, expansionPreview, invitation, canGuide, jobsInSlots, earlyArrival,
} from './game.mjs?v=15'
import { loadGame } from './storage.mjs?v=15'
import { BADGES, ROLES, customerNeed, experienced, shopTitle } from './career.mjs?v=1'
import { SHOP_TYPES as labels, jobLocation, taskButton, worklist, worklistMarkup } from './worklist.mjs?v=1'
import { soundEnabled, toggleSound, transactionFeedback, unlockSound } from './feedback.mjs?v=1'
import { drawMap } from './map.mjs?v=4'
import { SCENE_HEIGHT, SCENE_WIDTH, appointmentSpot, clipFrame, describeScene, hasRoute, makeClip, motionTitle, mountScene, replayable } from './scene.mjs?v=16'
import { shopCamera } from './shop-camera.mjs?v=15'
import { VEHICLES, vehicleImage } from './vehicles.mjs?v=4'
import { LESSONS, readLesson, saveLesson } from './tutorial.mjs?v=15'

const view = document.querySelector('#view')
const attachCamera = shopCamera(view)
const clock = document.querySelector('#clock')
const message = document.querySelector('#message')
const navigation = document.querySelector('.navigation')
const currency = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', maximumFractionDigits: 0 })
const money = (amount) => currency.format(amount)
const axes = { hub: '33% 42%', retail: '74% 34%', service: '62% 72%' }
const selection = { site: 'avenue', team: 'balanced' }
const STORAGE_REFRESH_MS = 12_000
let state
let page = 'overview'
let selectedShop = 'hub'
let inspected = null
let editingAppointment = null
let locatedAppointment = null
let clip = null
let stopDrawing
let catchUp
let pendingRequests = 0
let pendingAction = false
let requestQueue = Promise.resolve()
let noticeTimer
let lesson = null
let tasks = []
let collapsed = false
let summaryOpen = false
const trail = []

function action(type, label, attributes = '', classes = '') {
  return `<button type="button" class="button ${classes}" data-act="${type}" ${attributes}>${label}</button>`
}

function receiptLabel({ range, received }, ifSold = false) {
  if (!range) return received === null ? '旧记录缺少收款金额' : '实际收款 ' + money(received)
  const [low, high] = range
  if (low === high) return '本次免费'
  return (ifSold ? '卖出后预计收款 ' : '预计收款 ') + money(low) + '–' + money(high)
}

function jobPayment(job) {
  const payment = jobBilling(job)
  if (!payment) return ''
  const ifSold = ['lead', 'test'].includes(job.stage)
  const paid = Number.isFinite(payment.received)
  return `<span class="payment-badge${paid ? ' paid' : ''}">${receiptLabel(payment, ifSold)}</span>`
}

function showMessage(text) {
  clearTimeout(noticeTimer)
  message.textContent = text
  message.hidden = false
  noticeTimer = setTimeout(() => { message.hidden = true }, 4800)
}

function mapCard() {
  const openCount = Object.keys(state.stores).length
  const pins = Object.entries(labels).map(([id, title]) => {
    const [x, y] = axes[id].split(' ')
    const isOpen = Boolean(state.stores[id])
    return `<button class="map-pin ${id} ${isOpen ? 'is-open' : ''}" style="--x:${x};--y:${y}"
      type="button" data-pick="${id}" aria-pressed="${id === selectedShop}">
      <span class="pin-dot"></span><span>${title}</span>
      <span class="pin-status">${isOpen ? '点击进入门店' : id === 'hub' ? '还没开业' : '查看开店条件'}</span>
    </button>`
  }).join('')
  return `<section class="map-card" aria-labelledby="network-title">
    <div class="card-head">
      <div><h2 id="network-title">云港网点地图</h2><p>点建筑标签进入门店或查看开业条件</p></div>
      <span class="map-count"><b>${openCount}</b> / 3 家开业</span>
    </div>
    <div class="map-scene">
      <div class="map-world">
        <canvas id="network-map" width="1800" height="828" aria-hidden="true"></canvas>
        ${pins}
      </div>
    </div>
    <div class="map-key">
      <span><i class="key-dot hub"></i>卖车、提车和修车</span>
      <span><i class="key-dot retail"></i>看车、试驾和下单</span>
      <span><i class="key-dot service"></i>保养和修车</span>
    </div>
  </section>`
}

function openShop() {
  const cost = openingCost(selection.site, selection.team)
  const sites = Object.entries(SITES).map(([id, site]) => `
    <button type="button" class="choice" data-setting="site" data-value="${id}" aria-pressed="${selection.site === id}">
      <span class="choice-name">${site.name}</span><small>${site.detail}</small>
    </button>`).join('')
  const teams = Object.entries(TEAMS).map(([id, team]) => `
    <button type="button" class="choice team" data-setting="team" data-value="${id}" aria-pressed="${selection.team === id}">
      <span class="choice-name">${team.name}</span>
      <small>提车位 ${team.delivery} · 维修台 ${team.repair}</small>
    </button>`).join('')
  return `<section class="desk">
    <h2>准备开第一家店</h2>
    <div class="setup-step">
      <h3><span>1</span> 选择店址</h3>
      <div class="choices sites">${sites}</div>
    </div>
    <div class="setup-step">
      <h3><span>2</span> 选择接待能力</h3>
      <div class="choices teams">${teams}</div>
      <p class="subtle setup-info">开业后，待售车库各有 1 台轩逸家族和 N7。</p>
    </div>
    <div class="opening-total"><span>开店要花</span><strong>${money(cost)}</strong></div>
    <div class="opening-total remaining daily-cost"><span>每天固定开销</span><b>${money(SITES[selection.site].fixed + TEAMS[selection.team].fixed)}</b></div>
    <div class="opening-total remaining"><span>开业后可用资金</span><b>${money(state.cash - cost)}</b></div>
    ${action('open', '开始营业 <span aria-hidden="true">↗</span>', '', 'primary full' + (lesson===0?' guided-target':''))}
  </section>`
}

function branchOffer(id) {
  const branch = BRANCHES[id]
  const { allowed, reasons } = expansion(state, id)
  const achievements = [
    ['第一家店已开业', state.opened],
    ['经营满 3 个营业日', state.tick >= DAY_TICKS * 3],
    ['有顾客提过车，也有车修好取走', state.totals.deliveries && state.totals.repairs],
  ]
  if (state.stores.retail || state.stores.service) {
    achievements.push(['完成一次门店间送零件或转订单', state.totals.handoffs || state.totals.transfers])
  }
  const funding = '钱要够开店，再留出三天开销'
  achievements.push([funding, !reasons.includes(funding)])
  return `<section class="desk">
    <h2>开一家${branch.type}</h2>
    <p class="desk-intro">${branch.name}。${branch.detail}</p>
    <ul class="checklist">${achievements.map(([label, done]) =>
      `<li class="${done ? 'checked' : ''}"><span aria-hidden="true">${done ? '✓' : '○'}</span>${label}<small>${done ? '已完成' : '待完成'}</small></li>`).join('')}</ul>
    <div class="opening-total"><span>开店要花</span><strong>${money(branch.setup)}</strong></div>
    <div class="opening-total remaining"><span>每日固定支出</span><b>${money(branch.fixed)}</b></div>
    ${budgetNote(branch.setup,branch.fixed)}
    ${action('branch', '开设' + branch.type, 'data-shop="' + id + '"' + (allowed ? '' : ' disabled'), 'primary full')}
  </section>`
}

function groupJobs(jobs, empty) {
  if (!jobs.length) return '<p class="quiet">' + empty + '</p>'
  return '<div class="sheet-list">' + jobs.map((job) => `
    <button type="button" class="button sheet-item" data-inspect="job:${job.id}">
      <span><b>${job.customer}</b><small>${jobTitle(job)}</small></span>
      <span class="job-summary"><span>${jobStatus(state, job)}</span>${jobPayment(job)}</span>
    </button>`).join('') + '</div>'
}

function sheet(title, detail, content) {
  const back = trail.at(-1)
  return `<section class="desk inspector" aria-label="现场详情">
    ${back ? `<button type="button" class="text-button panel-back" data-back>‹ 返回${back.label}</button>` : ''}
    <div class="sheet-heading"><h2 tabindex="-1">${title}</h2><button type="button" class="close-sheet" aria-label="收起详情" data-inspect="close">×</button></div>
    ${detail ? '<p class="desk-intro">' + detail + '</p>' : ''}
    ${content}
  </section>`
}

function budgetNote(amount, daily = 0) {
  const { reserve, shortfall } = budget(state,amount,daily)
  return `<p class="budget-note${shortfall?' shortage':''}">留足 3 天开销 ${money(reserve)}${shortfall?'，还差 '+money(shortfall):''}</p>`
}

function stockButton(id, small = false) {
  const { arrival, cost, shortfall } = vehicleOffer(state,id)
  if (arrival) return '<small class="on-way">运输中</small>'
  return action('stock',shortfall?'资金不足':'进一台',
    'data-vehicle="' + id + '" aria-label="进一台' + VEHICLES[id].name + '，' + money(cost) + '"'+
    (shortfall?' disabled':''),small?'small':'primary')
}

function purchaseSheet(id) {
  const { arrival, cost, balance, eta, shortfall } = vehicleOffer(state,id)
  if (arrival) return modelDetails(id,true)
  const vehicle = VEHICLES[id]
  return sheet('确认进车',vehicle.name + ' · 库存 ' + state.vehicles[id] + ' 台',
    '<div class="model-portrait">' + modelPhoto(id) + '</div>' +
    `<dl class="upgrade-costs">
      <div><dt>本次扣款</dt><dd>−${money(cost)}</dd></div>
      <div><dt>进车后余额</dt><dd>${money(balance)}</dd></div>
      <div><dt>预计到店</dt><dd>${moment(eta)}</dd></div>
    </dl>${budgetNote(cost)}
    ${state.garage.includes(null)?'':'<p class="desk-intro">车位已满，车辆到店后先停在车库内侧。</p>'}
    ${action('confirm-stock','确认购入 1 台','data-vehicle="'+id+'" data-cash="'+state.cash+'" data-tick="'+state.tick+'"'+(shortfall?' disabled':''),'primary full')}
    <button class="text-button" type="button" data-back>取消进车</button>`)
}

function progressMeter(label, start, end) {
  return `<progress aria-label="${label}" data-start="${start}" max="${end-start}" value="0"></progress>`
}

function modelPhoto(id) {
  return `<img class="vehicle-photo" src="${vehicleImage(id)}" alt="${VEHICLES[id].name}侧视图" decoding="async">`
}

function vehicleCatalog() {
  return sheet('店里有哪些车', '点一款车看外观和动力类型。',
    '<div class="model-grid">' + Object.entries(VEHICLES).map(([id, vehicle]) => `
      <button type="button" class="model-card" data-inspect="model:${id}">
        <img class="vehicle-photo" src="${vehicleImage(id)}" alt="" decoding="async">
        <strong>${vehicle.name}</strong><small>${vehicle.power} · ${vehicle.shape}</small>
      </button>`).join('') + '</div>')
}

function modelDetails(id, inGarage = false) {
  const vehicle = VEHICLES[id]
  const portrait = '<div class="model-portrait">' + modelPhoto(id) + '</div>'
  if (!inGarage) {
    const leads = state.jobs.filter(j => j.shop===selectedShop && j.vehicle===id && !j.part && j.completed===null)
    return sheet(vehicle.name, vehicle.power + ' · ' + vehicle.shape,
      portrait + groupJobs(leads,'当前没有这款车的顾客订单。') +
      '<button type="button" class="button sheet-link" data-enter="hub" data-inspect="garage:'+id+'">前往待售车库</button>')
  }
  const { cost, arrival } = vehicleOffer(state,id)
  const demand = state.jobs.filter(j => j.vehicle === id && ['contract','delivery'].includes(j.stage) && j.completed === null)
  return sheet('待售车库 · ' + vehicle.name, vehicle.power + ' · ' + vehicle.shape,
    portrait + `<p class="desk-intro">库存 ${state.vehicles[id]} 台 · 进一台花 ${money(cost)}。</p>` +
    (arrival ? '<p class="quiet">已订购，预计 ' + moment(arrival.eta) + ' 到店，无需再买。</p>' :
      budgetNote(cost) + stockButton(id)) +
    (demand.length?'<h3 class="parts-queue-title">相关订单</h3>'+groupJobs(demand):'') +
    '<div><button type="button" class="button sheet-link" data-inspect="garage">查看全部库存</button></div>')
}

function jobSheet(job) {
  if (!job) return sheet('车辆详情', '', '<p class="quiet">这笔业务已结束，可以在经营记录查看。</p>')
  const status = jobStatus(state, job)
  const leadOrTest = ['lead','test'].includes(job.stage)
  const timing = jobTiming(job)
  const work = timing ? `<div class="work-progress">
    <p>本步骤还剩 <b data-work-end="${timing.end}"></b><small>（现实时间）</small></p>
    ${progressMeter('当前办理进度', timing.start, timing.end)}
  </div>` : ''
  const need = customerNeed(job)
  const active = job.completed === null
  const feedback = job.feedback ? '评价 ' + job.rating + '/5 · ' + job.feedback : ''
  const customer = `<p class="customer-quote">「${active?need.quote:feedback || '这次先看看，有需要再联系。'}」</p>`
  let link = ''
  if (canGuide(job)) {
    link = action('guide',need.action,'data-job="'+job.id+'"','primary full') +
      '<small class="action-help">给顾问一个接待重点，有机会促成订单。也可交给店员。</small>'
  } else if (job.guided && leadOrTest) link = '<p class="action-help">已安排顾问' + need.action + '。</p>'
  if (earlyArrival(state,job)) {
    link = '<p class="desk-intro">顾客提前半小时到了，接待位现在有空。不调整就按原预约接待。</p>'+
      action('early','提前接待','data-job="'+job.id+'"','early-action') + link
  }
  if (needsPart(state, job) || job.eta !== null || incomingPart(state,job)) {
    link = `<button type="button" class="text-button" data-inspect="parts:${job.id}">前往零件库</button>`
  }
  if (job.stage === 'delivery' && active && !timing && !state.vehicles[job.vehicle]) {
    link = `<button type="button" class="text-button" data-inspect="garage:${job.vehicle}">前往待售车库</button>`
  }
  if (!active) {
    const event = state.events.find(entry => entry.visual?.job === job.id && replayable(entry))
    if (event) link = `<button type="button" class="text-button" data-replay="${event.id}">回看办理过程 ▷</button>`
  }
  const bay = active && job.preferredBay !== undefined && !timing ? '<p class="action-help">优先安排 ' + (job.preferredBay+1) + ' 号维修台</p>' : ''
  return sheet(job.customer, (job.part?VEHICLES[job.vehicle].name+' · ':'') + jobTitle(job) + ' · ' + status,
    customer + bay + link + '<div class="model-portrait job-portrait">' + modelPhoto(job.vehicle) + '</div>' +
    (leadOrTest ? '<p class="desk-intro">试驾免费。</p>' : '') +
    '<div class="payment-details">' + jobPayment(job) + '</div>' + work)
}

function milestones() {
  const steps = [
    [state.opened, '第一家店开业', '选店址和接待能力'],
    [state.reports.length >= 3, '稳定营业', '经营满 3 个营业日'],
    [state.stores.retail || state.stores.service, '开第二家店', '扩大展厅覆盖或售后能力'],
    [state.stores.retail && state.stores.service, '三家店一起营业', '顾客可以看车、提车和保养'],
  ]
  const current = steps.findIndex(([done]) => !done)
  return `<section class="milestones">
    <h2>开店进度</h2>
    <ol>${steps.map(([done, title, detail], index) =>
      `<li class="${done ? 'done' : index === current ? 'current' : ''}">
        <span class="step-number">${done ? '✓' : index + 1}</span><div><b>${title}</b><small>${detail}</small></div></li>`).join('')}</ol>
  </section>`
}

function queue() {
  const shop = state.stores[selectedShop]
  if (!shop) return ''
  const jobs = state.jobs.filter((job) => job.shop === shop.id && job.completed === null)
  return `<section class="content-card">
    <div class="section-head"><h2>正在办理和等候的事</h2><span>${labels[shop.id]} · ${jobs.length} 笔</span></div>
    ${jobs.length ? `<ul class="job-list">${jobs.map((job) => `<li><button type="button" data-focus-job="${job.id}">
      <span><b>${jobTitle(job)}</b><small>${job.customer}${job.benefit ? ' · ' + job.benefit : ''}</small></span>
      <span class="job-next"><span>${jobStatus(state, job)}</span>${jobPayment(job)}</span>
    </button></li>`).join('')}</ul>` : '<p class="quiet">当前预约已处理。营业时间推进后会有新业务。</p>'}
  </section>`
}

function eventLink(event) {
  const { visual, link } = event
  const jobId = visual?.job ?? (link?.startsWith('job:') ? Number(link.slice(4)) : null)
  const job = jobId && state.jobs.find(j => j.id === jobId)
  if (job && visual?.kind !== 'open') return 'data-focus-job="' + job.id + '"'
  const key = link?.startsWith('job:') ? null : link ?? (visual?.resource ||
    (visual?.kind === 'stockArrive' ? 'garage:' + visual.vehicle : null))
  return key ? 'data-task="' + key + '" data-shop="' + event.shop + '"' : ''
}

function eventList(events, { detailed = true } = {}) {
  if (!events.length) return '<p class="quiet">开业后，这里会记下顾客提车、修好取车和零件送到的时间。</p>'
  return '<ol class="event-list">' + events.map((event) => {
    const link = eventLink(event)
    const end = event.type==='daily' || event.atClose
    const when = end ? '第 '+ dayOf(event.tick-1)+' 日 17:00' : moment(event.tick)
    return `<li class="event ${event.type}">
      <i aria-hidden="true"></i>
      <div><time>${when} · ${event.type==='daily'?'各门店':labels[event.shop]}</time>
      <b>${link?'<button type="button" class="event-link" '+link+'>'+event.title+'</button>':event.title}</b>
      ${detailed ? '<p>' + event.detail + '</p>' + eventMoney(event) : ''}
      ${replayable(event) ? `<button type="button" class="text-button" data-replay="${event.id}">回放 ▷</button>` : ''}</div>
    </li>`
  }).join('') + '</ol>'
}

function eventMoney(event) {
  const lines = (event.cashLines ?? []).map(({label, amount}) => ({
    label: amount ? '扣款 · ' + label : label,
    value: (amount ? '−' : '') + money(Math.abs(amount)),
    tone: amount ? 'debit' : '',
  }))
  const payment = event.payment
  if (payment) {
    const paid = Number.isFinite(payment.received)
    const costWasPaid = paid || ['deliveryStart','repairStart'].includes(event.visual?.kind)
    lines.push({
      label: payment.range ? '预计收款 · 顾客付款' : '收款 · 顾客付款',
      value: paid ? (payment.received ? '+' : '') + money(payment.received) : receiptLabel(payment).replace(/^预计收款 /, ''),
      tone: paid && payment.received ? 'credit' : '',
    })
    if (payment.service) lines.push({
      label: '本单零件成本' + (costWasPaid ? '（此前已付）' : ''),
      value: money(payment.itemCost),
      tone: '',
    }, {
      label: '本单运费' + (payment.shippingFee ? '（已扣）' : ''),
      value: payment.shippingFee === null ? '旧记录缺少金额' : money(payment.shippingFee),
      tone: '',
    })
  }
  if (!lines.length) return ''
  return `<dl class="event-money" aria-label="本事件的收付款和费用">${lines.map(({label,value,tone}) =>
    `<div><dt>${label}</dt><dd class="${tone}">${value}</dd></div>`).join('')}</dl>`
}

function inventory(kind, header = false) {
  const shop = state.stores[selectedShop]
  if (!shop) return ''
  const garage = kind === 'garage'
  const inTransit = state.shipments.filter(({ shop: destination, vehicle, jobId }) =>
    destination === shop.id && Boolean(vehicle) === garage && !jobId)
  const rows = garage ? Object.entries(VEHICLES).map(([key, car]) => {
    const arrival = inTransit.find((item) => item.vehicle === key)
    const { shortfall } = vehicleOffer(state,key)
    return `<li><button type="button" class="supply-name" data-inspect="garage:${key}">${car.name}<small>进一台花 ${money(car.cost)}</small>
      ${shortfall && !arrival?'<small class="shortage">还差 '+money(shortfall)+'</small>':''}</button>
      <b>${state.vehicles[key]} 台</b>${stockButton(key,true)}</li>`
  }) : Object.entries(shop.parts).map(([key, quantity]) => `<li>
    <span>${PARTS[key].name}<small>采购价 ${money(PARTS[key].cost)} / 件</small></span><b>${quantity} 件</b></li>`)
  const content = `${garage?'<p class="budget-note">留足 3 天开销 '+money(budget(state,0).reserve)+' 后可进车</p>':''}<ul class="supply-list">${rows.join('')}</ul>
    ${inTransit.length ? '<ul class="transit-list" aria-label="正在送到店里的货">' + inTransit.map((item) =>
      '<li>' + (garage ? VEHICLES[item.vehicle].name + ' · 1 台' : PARTS[item.part].name + ' · ' + (item.amount ?? 1) + ' 件') +
      ' · ' + moment(item.eta) + ' 到店</li>').join('') + '</ul>' : ''}`
  return header ? `<section class="content-card"><div class="section-head"><h2>${garage?'待售车库':'零件库'}</h2></div>${content}</section>` : content
}

function promiseText(job, finish) {
  const promised = job.originalPromise ?? job.promise
  if (promised == null) return ''
  if (finish > promised) return '<span class="shortage">需改约，原定 ' + moment(promised) + '</span>'
  return '<span class="on-time">可按原约定 ' + timeOf(promised) + ' 交车</span>'
}

function partsSheet(jobs, jobId) {
  if (jobId !== undefined) {
    const job = jobs.find(({ id }) => id === jobId)
    const back = '<button type="button" class="button sheet-link" data-inspect="parts">返回零件库</button>'
    if (!job) return sheet('零件库', '这笔送件已结束。', back)
    const part = PARTS[job.part]
    const detail = job.customer + ' · ' + part.name
    const batch = incomingPart(state,job)
    if (needsPart(state, job) || batch) {
      const choices = partOptions(state,job)
      const info = batch ? `<p class="quiet">店员已补货 ${batch.amount} 件，${moment(batch.eta)} 到店。${choices.length?'可等本批到货，或改用更快的送件方式。':'无需再买，店员会在到货后安排维修。'}</p>` : ''
      return sheet(batch?'零件库 · 等待到货':'零件库 · 安排送件',detail,
        info + `<div class="decision-options">${choices.map(option => {
          const payment = option.id === 'supplier' ? '零件款 ' + money(option.cost) :
            option.shippingFee ? '加急运费 ' + money(option.shippingFee) : '免运费'
          return action('part',`<b>${option.label} · ${payment}</b>
            <small>到货 ${moment(option.eta)}<br>预计取车 ${moment(option.finish)}</small>
            ${promiseText(job,option.finish)}${option.shortfall?'<small class="shortage">还差 '+money(option.shortfall)+'</small>':''}`,
            'data-job="'+job.id+'" data-method="'+option.id+'" data-eta="'+option.eta+'"'+(option.shortfall?' disabled':''),'decision-option')
        }).join('')}</div>` + (choices.length?'<p class="action-help">按当前工位估算，排队变化可能影响取车时间。点击方案即安排送件。</p>':'') + back)
    }
    if (job.eta === null) return sheet('零件库', detail, '<p class="quiet">这辆车的零件已备齐。</p>' + back)
    const route = state.events.find(event => event.visual?.job === job.id && event.visual.kind === 'partsSent' && hasRoute(event))
    return sheet('零件库 · 零件在路上', detail, `<p class="quiet">预计 ${moment(job.eta)} 到店。${job.rebooked?'已和顾客改约至 '+moment(job.promise)+' 取车。':'原取车预约不变。'}</p>` +
      (route ? `<button type="button" class="button sheet-link" data-replay="${route.id}">查看送件路线</button> ` : '') + back)
  }
  const requests = jobs.filter(job => needsPart(state,job) || job.eta !== null || incomingPart(state,job))
  const list = requests.length ? '<h3 class="parts-queue-title">需要零件的车辆</h3><div class="sheet-list">' + requests.map(job =>
    `<button type="button" class="button sheet-item" data-inspect="parts:${job.id}">
      <span><b>${job.customer}</b><small>${PARTS[job.part].name}</small></span><span>${needsPart(state,job)?'安排送件':'查看到货'}</span>
    </button>`).join('') + '</div>' : ''
  return sheet('零件库', '查看库存、补货和送件。', list + upgradeDetails('parts') + inventory('parts'))
}

function policyToggle(key, title, detail, disabled = false) {
  return `<button type="button" class="policy-toggle" data-act="policy" data-policy="${key}" aria-pressed="${state.policies[key]}" ${disabled ? 'disabled' : ''}>
    <span><b>${title}</b><small>${detail}</small></span>
    <span class="switch" aria-hidden="true"></span>
  </button>`
}

function teamProgress(role) {
  const store = state.stores[selectedShop]
  const { title, perk, target } = ROLES[role]
  const done = store.experience[role] ?? 0
  const trained = experienced(store,role)
  return `<div class="role-progress"><div><b>${title}</b><span>${trained?'已熟练 · '+done+' 次':done+' / '+target+' 次'}</span></div>
    <progress aria-label="${title}熟练度" value="${done}" max="${target}"></progress>
    <small>${trained?'':'熟练后，'}${perk}</small></div>`
}

function staffDetails(role) {
  const jobs = role === 'parts' ? state.jobs.filter(j => j.shop===selectedShop && (j.eta!==null || incomingPart(state,j))) :
    jobsInSlots(state,selectedShop,role).filter(Boolean)
  return sheet('岗位详情','每完成一次对应工作，就积累一次经验。',teamProgress(role) +
    groupJobs(jobs,'当前没有正在办理的顾客业务。') +
    '<button type="button" class="button sheet-link" data-inspect="staff">查看员工分工</button>')
}

function management() {
  const transferReady = state.totals.transfers > 0
  const store = state.stores[selectedShop]
  return `<p class="desk-intro">全部门店每日固定支出 ${money(fixedCost(state))}</p>
    ${policyToggle('replenish','缺车或常用零件时自动买','留够三天开销再采购。专用修车零件由你选送件方式。')}
    ${policyToggle('transfer','让店员从别店取零件',transferReady ?
      '别店有货时自动安排普通调件，必要时会和顾客改约。':'先安排一次跨店送件，等零件到店后就能开启。', !transferReady)}
    <h3 class="parts-queue-title">本店岗位成长</h3>
    ${Object.keys(ROLES).filter(role => store.capacity[role]).map(teamProgress).join('')}`
}

function upgradeDetails(resource, confirm = false) {
  const option = shopUpgrade(state,selectedShop,resource)
  if (!option) return ''
  const { area, unit, capacity, limit, increase, price, daily, added, affordable } = option
  const usage = '已启用 '+capacity+' / '+limit+' 个'+unit
  const info = queueInfo(state,selectedShop,resource)
  const stats = ['sales','delivery','repair','intake'].includes(resource) ?
    `<p class="queue-info">待办 ${info.queued} 笔${info.blocked?'，其中 '+info.blocked+' 笔等货':''} · 今天已有 ${info.waited} 次排队<br>已开始的业务平均等待 ${info.average} 分钟</p>` : ''
  if (!confirm) return '<div class="area-capacity"><small>'+usage+'</small>' +
    (increase > 0 ? '<button type="button" class="button small" data-inspect="upgrade:'+resource+'">查看扩建</button>' : '')+'</div>'+stats
  if (!increase) return '<p class="quiet">'+usage+'，预留位置已全部启用。</p>'
  const estimate = expansionPreview(state,selectedShop,resource)
  let impact = ''
  if (estimate) {
    const delta = estimate.current - estimate.expanded
    impact = `<div class="forecast"><b>今天余下的累计等待时间</b>
      <strong>${estimate.current} → ${estimate.expanded} 分钟</strong>
      <small>${delta>0?'预计少等 '+delta+' 分钟。':'目前无需靠扩建缩短排队。'}按当前已知订单模拟，未计算临时来客。</small></div>`
  } else if (resource === 'garage') {
    const total = Object.values(state.vehicles).reduce((sum,n)=>sum+n,0)
    impact = `<p class="quiet">现有 ${total} 台车，${state.shipments.filter(s=>s.vehicle).length} 台在途。车位 ${capacity} → ${capacity+increase} 个。</p>`
  } else if (resource === 'waiting') {
    const n = state.jobs.filter(j=>j.shop===selectedShop && j.stage==='repair' && j.completed===null && j.until===null).length
    impact = `<p class="quiet">正在等候 ${n} 台，场外等候 ${Math.max(0,n-capacity)} 台。增加车位可减少场外等候。</p>`
  } else {
    impact = '<p class="quiet">例如保养套件每批采购款 '+money(3*PARTS.maintenance.cost)+' → '+money(5*PARTS.maintenance.cost)+'，可多备 2 件。</p>'
  }
  return '<p class="desk-intro">'+usage+'。'+added+'</p>'+stats+impact+'<dl class="upgrade-costs">' +
    '<div><dt>扩建费</dt><dd>'+money(price)+'</dd></div>' +
    '<div><dt>每天增加固定开销</dt><dd>'+money(daily)+'</dd></div></dl>' +
    budgetNote(price,daily) +
    action('upgrade','启用'+area+'预留区','data-shop="'+selectedShop+'" data-resource="'+resource+
      '" data-capacity="'+capacity+'"'+(affordable?'':' disabled'),'primary sheet-link')
}

function goalsPanel() {
  const count = Object.keys(state.badges).length
  const goals = Object.entries(BADGES).map(([id,badge]) => {
    const time = state.badges[id]
    return `<li class="${time===undefined?'':'achieved'}"><b>${badge.title}</b><small>${badge.goal}</small>
      ${time===undefined?'':'<time>'+moment(time)+' 达成</time>'}</li>`
  }).join('')
  return sheet('店长成长',shopTitle(state)+' · 已达成 '+count+' / '+Object.keys(BADGES).length,
    '<ol class="goals">'+goals+'</ol><button type="button" data-page="network" class="button">查看开店进度</button>')
}

function invitePanel() {
  const offer = invitation(state,selectedShop)
  if (!offer) return sheet('邀约看车','今天的邀约已完成或时段已过。明天 09:00 可再次安排。','')
  const name = VEHICLES[offer.vehicle].name
  return sheet('邀约下午看车','销售顾问联系到一位对 '+name+' 感兴趣的顾客。',
    '<div class="model-portrait">'+modelPhoto(offer.vehicle)+'</div><p class="quiet">预计 '+moment(offer.at)+' 到店。'+
    (offer.crowded?'同时段已有预约，新增接待可能让顾客多等一会儿。':'会占用一个接待位，顾客试驾后有机会下单。')+
    '不邀约就为临时到店的顾客留出时间。</p>' +
    action('invite','请顾问邀约到店','data-shop="'+selectedShop+'" data-at="'+offer.at+'"','primary sheet-link'))
}

function catchUpPanel() {
  const { minutes, deliveries, repairs, received, spent, badges, capped } = catchUp
  const attention = tasks.filter(t => ['decision','improve'].includes(t.kind))
  return `<section class="desk return-panel"><h2>欢迎回来，店长</h2>
    <p class="desk-intro">离开 ${minutes} 分钟 · 全部门店${capped?' · 按 8 小时结算':''}</p>
    <dl class="upgrade-costs">
      <div><dt>提车 / 保养维修</dt><dd>${deliveries} 台 / ${repairs} 台</dd></div>
      <div><dt>实际收款</dt><dd class="on-time">+${money(received)}</dd></div>
      <div><dt>实际扣款</dt><dd class="shortage">−${money(spent)}</dd></div>
    </dl>
    ${badges.length?'<button type="button" class="text-button" data-inspect="goals">新成就 · '+badges.map(key=>BADGES[key].title).join('、')+'</button>':''}
    <p class="desk-intro">${attention.length?'有 '+attention.length+' 件事值得看看':'暂时没有需要介入的业务'}</p>
    ${attention.slice(0,2).map(t=>taskButton(t,true)).join('')}
    <div class="summary-actions"><button type="button" class="button primary" data-inspect="tasks">${attention.length?'前往处理':'查看业务'}</button>
    <button type="button" class="text-button" data-summary="dismiss">稍后再看</button></div>
    <button type="button" class="text-button" data-page="records">查看收支明细</button></section>`
}

function shopOverview() {
  if (summaryOpen && catchUp) return catchUpPanel()
  const local = tasks.filter(t => t.shop === selectedShop)
  const recent = state.events.filter(event => event.shop === selectedShop).slice(0, 2)
  const capacity = state.stores[selectedShop].capacity
  const next = Object.entries(BADGES).find(([key]) => state.badges[key]===undefined)?.[1]
  return `<section class="desk overview-desk" aria-labelledby="shop-info">
    <div class="section-head"><h2 id="shop-info">门店近况</h2>
      <button type="button" class="text-button" data-inspect="tasks">全部业务 ${tasks.length} ›</button></div>
    ${local.slice(0,2).map(task=>taskButton(task)).join('') || '<p class="desk-intro">当前业务已处理完，店员在等下一位顾客。</p>'}
    <div class="quick-links">
    ${capacity.garage?'<button type="button" class="button" data-inspect="garage">待售车库</button>':''}
    ${capacity.parts?'<button type="button" class="button" data-inspect="parts">零件库</button>':''}
    ${capacity.sales && !capacity.garage?'<button type="button" class="button" data-inspect="sales">看车和试驾</button>':''}
    </div>
    <button type="button" class="goal-link" data-inspect="goals"><span>${shopTitle(state)} · ${Object.keys(state.badges).length}/${Object.keys(BADGES).length}</span>
      <b>${next?'下一目标 · '+next.title:'全部成就已达成'} ›</b>
      ${next?'<small>'+next.goal+'</small>':''}</button>
    ${eventList(recent,{ detailed:false })}
    <button type="button" class="text-button" data-page="records">查看经营记录 ↗</button></section>`
}

function fieldDetails(model) {
  if (!inspected) return shopOverview()
  const { jobs } = model
  if (inspected === 'tasks') return sheet('全部业务','先看需要你决定的事，其他业务店员会继续办。',worklistMarkup(tasks))
  if (inspected === 'goals') return goalsPanel()
  if (inspected === 'invite') return invitePanel()
  if (inspected.startsWith('staff:')) return staffDetails(inspected.slice(6))
  if (inspected.startsWith('buy:')) return purchaseSheet(inspected.slice(4))
  if (inspected.startsWith('upgrade:')) {
    const resource = inspected.slice(8)
    const option = shopUpgrade(state,selectedShop,resource)
    if (option) return sheet('扩建'+option.area, '', upgradeDetails(resource,true))
  }
  if (inspected.startsWith('job:')) {
    return jobSheet(state.jobs.find(({id})=>id===Number(inspected.split(':')[1])))
  }
  if (inspected === 'cars') return vehicleCatalog()
  if (inspected.startsWith('model:')) return modelDetails(inspected.slice(6))
  if (inspected.startsWith('garage:')) return modelDetails(inspected.slice(7), true)
  if (inspected === 'sales') {
    return sheet('看车和试驾', '点顾客查看接待进度。',
      upgradeDetails('sales') +
      groupJobs(jobs.filter(({stage})=>['lead','test','contract','handoff'].includes(stage)), '目前没有顾客等着试驾。有预约后会出现在这里。') +
      '<button type="button" class="button sheet-link" data-inspect="cars">看看店里有哪些车</button>')
  }
  if (inspected === 'delivery') {
    return sheet('顾客提车区', '新车到店、顾客付好款、店员检查完车辆后，就能交给顾客。',
      upgradeDetails('delivery') + groupJobs(jobs.filter(({stage})=>stage==='delivery'),'现在没有人来提车。'))
  }
  if (inspected === 'garage') return sheet('待售车库', '查看库存、单车进价和到车时间。', upgradeDetails('garage')+inventory('garage'))
  if (inspected === 'parts') return partsSheet(jobs)
  if (inspected.startsWith('parts:')) return partsSheet(jobs, Number(inspected.slice(6)))
  if (inspected === 'staff') return sheet('交给店员做', '开启后，店员会按下面的安排自动处理，包括你离开的时候。', management())
  if (inspected === 'repair') {
    const bays = model.bays.map(({job},i) =>
      '<button type="button" class="button sheet-item" data-inspect="' + (job?'job:'+job.id:'bay:'+i) + '">' +
      '<b>' + (i+1) + ' 号维修台</b><span>' + (job?job.customer+' · 维修中':'空闲') + '</span></button>').join('')
    return sheet('维修区', '选择维修台查看工单或安排车辆。', upgradeDetails('repair')+'<div class="sheet-list">' + bays + '</div>')
  }
  if (inspected === 'waiting') return sheet('等候区', '车辆在这里等零件或空闲的维修台。',
    upgradeDetails('waiting') + groupJobs(model.waiting.map(({job})=>job),'现在没有在店等候的车辆。'))
  const bay = inspected.startsWith('bay:') ? Number(inspected.split(':')[1]) : null
  const repair = jobs.filter((job)=>job.stage==='intake'||(job.stage==='repair'&&job.until===null))
  if (bay === null) return sheet('维修登记', '店员在这里确认车主想做哪些检查、保养或维修。',
    upgradeDetails('intake')+groupJobs(repair,'现在没有车等着登记。'))
  const repairChoices = repair.length ? '<div class="sheet-list">' + repair.map((job)=>
    action('bay', `<span><b>${job.customer}</b><small>${jobTitle(job)}</small></span>
      <span class="job-summary"><span>${job.preferredBay===bay?'已安排':'安排到这台'}</span>${jobPayment(job)}</span>`,
      'data-job="' + job.id + '" data-bay="' + bay + '"'+(job.preferredBay===bay?' disabled':''), 'sheet-item')).join('') + '</div>' :
    '<p class="quiet">这张维修台空着。车到店、零件齐了才能开工。</p>'
  return sheet((bay+1) + ' 号维修台', '优先用这张台，忙时店员会改用其他空台。', repairChoices + upgradeDetails('repair'))
}

function operatingClock() {
  if (!state.opened) return ''
  const start = state.tick - state.tick % DAY_TICKS
  return `<div class="operating-clock">
    <div class="day-progress">
      <span>营业进度 · 09:00–17:00</span>
      ${progressMeter('本营业日进度', start, start+DAY_TICKS)}
    </div>
    ${action('pause', state.paused ? '继续营业' : '暂停营业', '', 'secondary')}
  </div>`
}

function statusRibbon() {
  const last = state.events.find(event => event.shop === selectedShop && replayable(event))
  const stores = Object.keys(state.stores)
  const missing = waitingForParts(state).length
  return `<div class="ribbon">
    ${stores.length>1?'<select aria-label="切换门店" data-shop-switch>'+stores.map(id=>'<option value="'+id+'"'+(id===selectedShop?' selected':'')+'>'+labels[id]+'</option>').join('')+'</select>':''}
    <span>已提车 ${state.totals.deliveries} 台 · 已保养或修好 ${state.totals.repairs} 台</span>
    ${catchUp?'<button type="button" class="button" data-summary="open">回店摘要</button>':''}
    ${missing?'<button type="button" class="button pending" data-pending>'+missing+' 辆车缺零件</button>':''}
    ${last ? `<button type="button" class="button" data-replay="${last.id}">回看刚才 ▷</button>` : ''}
    <button type="button" class="button" data-inspect="staff">交给店员做</button>
    <button type="button" class="button" data-inspect="cars">查看六款车</button>
    <button type="button" class="button sound" data-sound aria-pressed="${soundEnabled()}">音效${soundEnabled()?'开':'关'}</button>
  </div>`
}

function lessonJob() {
  const jobs = state.jobs.filter(j=>j.shop==='hub' && j.completed===null)
  if (lesson===1) return jobs.find(canGuide)
  if (lesson===2) return jobs.find(j => j.preferredBay===undefined && (j.stage==='intake' || (j.stage==='repair' && !j.until)))
}

function tutorialBand() {
  if (lesson === null || selectedShop !== 'hub') return ''
  const { title, text, button } = LESSONS[lesson]
  const current = lessonJob()
  const fallback = (lesson===1 || lesson===2) && !current
  return `<section class="lesson" aria-labelledby="lesson-title">
    <span class="lesson-count" aria-label="新手教程第 ${lesson+1} 步，共 ${LESSONS.length} 步">${lesson+1} / ${LESSONS.length}</span>
    <div class="lesson-copy"><h2 id="lesson-title" tabindex="-1">${title}</h2>
    <p>${fallback?'当前没有需要安排的顾客。打开对应区域了解下一次如何处理。':text}</p></div>
    <div class="lesson-actions">
      <button type="button" class="button" data-tutorial="locate">${fallback?(lesson===1?'参观展厅':'查看维修区'):button}</button>
      ${lesson===3 && inspected==='parts'?'<button type="button" class="button primary" data-tutorial="next">完成教程</button>':''}
      <button type="button" class="text-button" data-tutorial="skip">跳过</button>
    </div>
  </section>`
}

function panelBar() {
  const urgent = tasks.filter(t => t.kind==='decision').length
  const optional = tasks.filter(t => t.kind==='improve').length
  return `<div class="panel-bar">
    <button type="button" data-inspect="tasks" class="task-open ${urgent?'urgent':''}">
      ${urgent?'待决定 '+urgent+' · ':''}${optional?'可优化 '+optional:urgent?'查看业务':'店员已接手'} ›
    </button>
    <button type="button" class="text-button" data-inspect="goals">成长</button>
    <button type="button" class="text-button mobile-toggle" aria-expanded="${!collapsed}" data-collapse>${collapsed?'展开':'收起'}</button>
  </div>`
}

function spotMarkup(spot, located, selected) {
  const { key,label,name,status='',x,y,w,h,path,repair,secondary,zone,reserve,actor,spot:id,visitor,worker,hint } = spot
  const guided = selectedShop==='hub' && ((lesson===1 && zone==='showroom') ||
    (lesson===2 && (zone==='repair'||repair)) || (lesson===3 && zone==='parts'))
  return `
    <button type="button" data-inspect="${key}" aria-label="${name}" aria-pressed="${selected}"
      ${repair?'data-repair':''} ${zone?'data-zone="'+zone+'"':''} ${reserve?'data-reserve="'+reserve+'"':''}
      ${actor?'data-actor="'+actor+'"':''} ${id?'data-spot="'+id+'"':''} ${visitor?'data-visitor="'+visitor+'"':''}
      ${worker?'data-worker="'+worker+'"':''} data-hint="${hint || name}"
      ${spot.owner?'data-owner="'+spot.owner+'"':''}
      ${located?'data-located':''}
      class="scene-spot ${status} ${secondary?'secondary-spot':''} ${guided?'guided-target':''}"
      style="left:${x/SCENE_WIDTH*100}%;top:${y/SCENE_HEIGHT*100}%;width:${w/SCENE_WIDTH*100}%;height:${h/SCENE_HEIGHT*100}%">
      <svg viewBox="0 0 ${w} ${h}" aria-hidden="true" focusable="false"><path d="${path}"></path></svg>
      ${label?'<span>'+label+'</span>':''}
    </button>`
}

function overview(model) {
  const panel = model.open ? fieldDetails(model) : openShop()
  const title = model.open ? state.stores[selectedShop].name : '开起第一家店'
  const destination = locatedAppointment && appointmentSpot(model, locatedAppointment)
  const picked = destination ?? model.targets.find(spot => spot.key===inspected && spot.name===pickedSpot)
    ?? model.targets.find(spot=>spot.key===inspected)
  return `<section class="stage-card" aria-labelledby="stage-name">
    ${tutorialBand()}
    <div class="stage-layout" style="--scene-ratio:${SCENE_WIDTH} / ${SCENE_HEIGHT}">
    <div class="shop-stage">
      <div class="shop-camera" data-shop="${selectedShop}"${model.open ? ' tabindex="0" role="region" aria-label="门店画面，按住拖动，滚轮缩放，键盘可用方向键、加减键和 0"' : ''}>
        <div class="shop-world">
          <canvas id="shop-ground" width="${SCENE_WIDTH}" height="${SCENE_HEIGHT}" aria-hidden="true"></canvas>
          <canvas id="shop-scene" width="${SCENE_WIDTH}" height="${SCENE_HEIGHT}" aria-hidden="true"></canvas>
          <div class="scene-spots">${model.targets.map(spot=>spotMarkup(spot,spot===destination,spot===picked)).join('')}
            ${model.open ? '<button type="button" class="scene-spot" data-motion-spot aria-label="查看进行中的业务" hidden><svg aria-hidden="true" focusable="false"><path></path></svg></button>' : ''}
          </div>
        </div>
      </div>
      <div class="stage-title">
        <h1 id="stage-name">${title}</h1>
        <p>${model.open ? '<span class="mouse-help">拖动画面 · 滚轮缩放 · 双击空地或按 0 复位</span><span class="touch-help">单指拖动 · 双指缩放 · 点物体查看详情</span>' : '先选店址，决定能同时接待多少辆车'}</p>
      </div>
      <div class="spot-tooltip" role="tooltip" hidden></div>
      <div class="motion-caption" data-playing hidden role="status"></div>
    </div>
    <aside class="stage-sheet${model.open?' opened':''}${model.open && collapsed?' collapsed':''}" data-panel="${selectedShop}:${inspected ?? 'overview'}" aria-label="门店信息">
      ${model.open?panelBar():''}${panel}
    </aside>
    </div>
    ${model.open ? '<div class="stage-footer">' + statusRibbon() + operatingClock() + '</div>' : ''}
  </section>
  ${model.open ? `<details class="floor-details"><summary>看店里的业务和库存</summary>
    <div class="lower-grid">${queue()}${model.layout.parts?inventory('parts',true):''}
      ${model.layout.garage?inventory('garage',true):''}</div>
  </details>` : ''}`
}

function activeRoutes() {
  const routes = state.shipments.filter(({source})=>source).map((item)=>{
    const route = state.events.find((event)=>event.visual?.job===item.jobId && event.visual.kind==='partsSent')
    return `<li><div><b>${labels[item.source]} → ${labels[item.shop]}</b>
      <small>${PARTS[item.part].name} · ${moment(item.eta)} 到店</small></div>
      ${route ? `<button type="button" class="button" data-replay="${route.id}">看路线</button>` : ''}</li>`
  })
  const handoff = state.events.find((event)=>event.visual?.kind==='handoff')
  if (handoff) routes.push(`<li><div><b>零售中心 → 全功能店</b><small>${handoff.title} · ${moment(handoff.tick)}</small></div>
    <button type="button" class="button" data-replay="${handoff.id}">回看交接</button></li>`)
  return routes.length ? '<ul class="route-list">' + routes.join('') + '</ul>' :
    '<p class="quiet">门店互相送零件或转订单时，可以在这张地图上看到进度。</p>'
}

function network() {
  const branch = selectedShop !== 'hub' && !state.stores[selectedShop]
  return `<div class="network-header"><h1>区域地图</h1>${operatingClock()}</div>
    <div class="workspace">
      ${mapCard()}
      ${branch ? branchOffer(selectedShop) : `<section class="desk">
        <h2>门店之间的订单和送货</h2>${activeRoutes()}
        ${!state.opened ? '<button type="button" class="button primary full" data-enter="hub">回去开第一家店</button>' : ''}
      </section>`}
    </div>
    <div class="route-caption" data-playing hidden role="status"></div>
    ${milestones()}`
}

function appointmentRow({ job, location, title, at, status, edit }) {
  const times = edit ? scheduleChoices(state, job).filter(time => edit !== '改约' || time !== at) : []
  const expanded = times.length > 0 && editingAppointment === job.id
  const controls = times.length ? `<button type="button" class="button small"
    data-edit-appointment="${job.id}" aria-expanded="${expanded}"
    aria-label="${expanded ? '收起' : edit} · ${job.customer}${title}">${expanded ? '收起' : edit}</button>` : ''
  const choices = expanded ? `<tr class="appointment-choices"><td colspan="3">
    ${times.map(time => {
      const finish = plannedFinish(state,job,time)
      const delivery = job.stage === 'delivery'
      const change = delivery && finish > (job.originalPromise ?? job.promise)
      return action('schedule',`<b>${moment(time)} 开始</b>
        <small>${delivery?'预计检查完':'预计试驾结束'} ${moment(finish)}</small>
        ${delivery?promiseText(job,finish):''}
        ${change?'<strong>确认改约至 '+moment(finish)+' 提车</strong>':''}`,
        'data-job="' + job.id + '" data-at="' + time + '" data-finish="' + finish + '"','schedule-option')
    }).join('')}
  </td></tr>` : ''
  return `<tr data-appointment-job="${job.id}" data-location="${location}">
    <td class="appointment-time">${at == null ? '待定' : `<span>第 ${dayOf(at)} 日</span><b>${timeOf(at)}</b>`}</td>
    <th scope="row">${job.customer}<small>${labels[job.shop]} · ${VEHICLES[job.vehicle].name}</small></th>
    <td><div class="appointment-item"><div><button type="button" class="appointment-link" data-locate-appointment="${job.id}:${location}"
      aria-label="${title} · ${job.customer} · 查看现场">${title}</button><small>${status}</small></div>${controls}</div></td>
  </tr>${choices}`
}

function appointments() {
  const schedule = jobAppointments(state)
  return `<div class="network-header"><h1>预约表</h1>${operatingClock()}</div>
    <section class="content-card appointment-card" aria-label="各门店预约">
      ${schedule.length ? `<table aria-label="各门店预约时间">
        <thead><tr><th scope="col">预约时间</th><th scope="col">顾客与门店</th><th scope="col">预约事项</th></tr></thead>
        <tbody>${schedule.map(appointmentRow).join('')}</tbody>
      </table>` : `<p class="quiet">${state.opened ? '目前没有待办预约。' : '开门营业后，这里会显示各店预约。'}</p>`}
    </section>`
}

function records() {
  const reports = state.reports.map((report) => `<tr>
    <th scope="row">第 ${report.day} 日</th><td>${report.deliveries}</td><td>${report.repairs}</td>
    <td>${report.onTime} / ${report.rebooked} / ${report.late}</td>
    <td>${money(report.revenue)}</td><td>${money(report.itemCosts)}</td>
    <td>${money(report.costs)}</td><td>${money(report.cash)}</td></tr>`).join('')
  return `<div class="title-row"><div><h1>经营记录</h1><p>点开的每笔业务会列出收款与费用。日终表汇总当天收款、已完成业务的车辆和零件成本，以及固定开销和运费。</p></div></div>
    <section class="content-card report-card">
      <div class="section-head"><h2>日终结算</h2><span>最近 21 个营业日</span></div>
      ${reports ? `<div class="table-wrap"><table>
        <thead><tr><th>营业日</th><th>顾客提车</th><th>保养或修好</th><th>准时 / 改约 / 晚于约定</th>
        <th>当天实际收款</th><th>车辆和零件成本</th><th>固定开销和运费</th><th>收店时余额</th></tr></thead>
        <tbody>${reports}</tbody></table></div>` : '<p class="quiet">营业时钟走到 17:00 后生成当天结算。</p>'}
    </section>
    <section class="content-card history-card"><div class="section-head"><h2>业务时间线</h2></div>${eventList(state.events)}</section>`
}

function guide() {
  const entries = [
    ['三种店分别做什么', '全功能店能卖车、让顾客提车，也能修车。零售中心能看车、试驾和下单，订好的新能源车去首店提。服务中心做保养和维修。',
      'https://www.dongfeng-nissan.com.cn/about/dealer-league/dealer-league', '东风日产专营店加盟说明'],
    ['顾客什么时候能提车', '店员找到订单里的车，确认顾客付好款，再检查车辆和资料。车留给顾客以后就从库存扣掉，顾客开走时才算卖掉一台。',
      'https://swt.xinjiang.gov.cn/xjswt/c114340/201908/85331898043b4322b07f383c4ba53ba4.shtml', '《汽车销售管理办法》'],
    ['为什么空着维修台还不能开工', '店员要先问清车主要修哪里、同意花多少钱。维修台、技师和零件都准备好，车才会开上维修台。修好后还要检查一次。',
      'https://www.gov.cn/gongbao/2024/issue_11146/202402/content_6930538.html', '《机动车维修管理规定》'],
    ['保养有哪些免费项目', '不同车、不同保养次数，免费项目可能不同。第一天的轩逸会演示一次保养，检查、机油和机油滤芯免费。实际项目查随车手册。',
      'https://www.dongfeng-nissan.com.cn/owner/commitment', '东风日产售后服务承诺'],
  ]
  return `<div class="title-row"><div><h1>业务手册</h1><p>想知道店员为什么这样处理时，可以回来查。</p></div>
    <button type="button" class="button primary" data-tutorial="restart">重新看新手教程</button></div>
  <div class="guide-grid">
    <article class="content-card guide-card"><h2>我现在能做什么</h2>
      <p>先看「全部业务」。待决定的事需要你处理，可优化的事不操作也能继续营业。已安排的业务正在等顾客、车或零件，办理中的业务由员工完成。</p>
      <p>接待前先听顾客的需求，安排有针对性的讲解。空闲时可以邀约下午看车，高峰期也可以保留接待位。顾客满意后，有机会带同一辆车回来保养。</p>
    </article>
    <article class="content-card guide-card"><h2>先算时间，再花钱</h2>
      <p>提车前检查要占用提车位，零件到店后还需要维修时间。选择方案时留意预计交车时间和是否要改约。已有整批补货在途时，只有更早完工的调件方式才会显示。</p>
      <p>采购或扩建前会留出三天固定开销。点路障比较已知业务在扩建前后的等待时间。零件库扩建后每批备货更多，也会占用更多资金。</p>
    </article>
    <article class="content-card guide-card"><h2>看懂现场与成长</h2>
      <p>鼠标指向物体就能看用途，点击员工了解岗位能力。点「成长」看店长称号和成就。员工按完成的工作积累经验，熟练后能更高效地接待或维修。</p>
      <p>拖动和滚轮控制镜头，双击空地恢复全景。手机可双指缩放、收起详情。音效默认关闭，开启后也可随时静音。经营节奏、顾客偏好与岗位成长均为模拟规则。</p>
    </article>
    ${entries.map(([title, detail, url, source]) => `<article class="content-card guide-card">
      <h2>${title}</h2><p>${detail}</p><a href="${url}" target="_blank" rel="noopener noreferrer">${source} ↗</a></article>`).join('')}
    <article class="content-card guide-card"><h2>离店与回店</h2>
      <p>离开满 10 分钟后，回到现场可查看回店摘要。摘要分别列出实收和实付，含采购与日终开销。点「稍后再看」可以先操作，之后从下方「回店摘要」重新打开。</p>
      <p>营业从 09:00 持续到 17:00。现实约 60 分钟过一个营业日，员工按时段逐步处理业务。关页后按实际离开时长补算，最多计算 8 个现实小时。</p>
      <p>暂停时，时间、正在做的事和送货都会停下。点展厅、车或维修台可以查看进度。「回看刚才」会重放顾客试驾、提车或取车的经过。</p>
      <p>此设备的这个浏览器保存门店进度。用不同浏览器或独立的浏览器配置，可以各自开店。</p>
    </article>
  </div>`
}

function play(events, replay = false, previous = null) {
  if (!events.length) return
  const now = performance.now()
  const model = page === 'overview' ? describeScene(state,selectedShop) : null
  const sameScene = clip?.shop===selectedShop && clip?.page===page
  const { steps, parkedCars } = makeClip(events,replay,model,previous,sameScene ? clip.parkedCars : null)
  if (!replay && sameScene && !clip.replay && clipFrame(clip,now)) {
    clip.steps.push(...steps)
    clip.parkedCars = parkedCars
  } else {
    clip = { steps, parkedCars, start: now, replay, page, shop: selectedShop }
    if (state.paused && !replay) clip.pausedAt = now
  }
}

function viewEvent(event) {
  trail.length = 0
  summaryOpen = false
  collapsed = false
  const regional = hasRoute(event) && ['partsSent','handoff'].includes(event.visual.kind)
  page = regional ? 'network' : 'overview'
  selectedShop = regional ? event.visual.to : event.shop
  inspected = null
  clip = null
  if (event.visual.kind !== 'partsSent') play([event], true)
  render()
  window.scrollTo({ top: 0 })
}

function frameLabel(frame) {
  const element = view.querySelector('[data-playing]')
  if (!element) return
  element.hidden = !frame
  if (!frame) {
    element.textContent = ''
    return
  }
  const payment = frame.event.payment
  element.textContent = (frame.replay ? '回放 · ' : '') + motionTitle(frame.event) +
    (payment ? ' · ' + receiptLabel(payment) : '')
}

function mountMap(canvas, film, reduced) {
  const moving = !reduced && !state.paused && state.shipments.some(({source})=>source)
  let raf, lastTime = -Infinity, label
  function draw(now) {
    const frame = reduced ? null : clipFrame(film, now)
    if (now-lastTime >= (frame ? 32 : 500) || frame?.event.id !== label) {
      lastTime = now
      const tick = reduced ? state.tick : displayedTick(clockCredit(state))
      drawMap(canvas, state, selectedShop, frame, tick)
      if (frame?.event.id !== label) { label = frame?.event.id; frameLabel(frame) }
    }
    if ((frame && film.pausedAt === undefined) || moving) raf = requestAnimationFrame(draw)
  }
  draw(performance.now())
  return () => cancelAnimationFrame(raf)
}

function slotFraction(credit) {
  // Keep the clock within the current slot until the matching transactions are saved.
  return Math.min(credit, TICK_MS-1) / TICK_MS
}

function displayedTick(credit) {
  return state.tick + slotFraction(credit)
}

function updateClock(credit = clockCredit(state)) {
  const minute = Math.floor(slotFraction(credit)*MINUTES_PER_TICK)
  const display = clock.querySelector('[data-clock-time]')
  const time = timeOf(state.tick, minute)
  if (display.textContent !== time) display.textContent = time
  const current = displayedTick(credit)
  for (const meter of view.querySelectorAll('progress[data-start]')) {
    meter.value = current - Number(meter.dataset.start)
  }
  for (const countdown of view.querySelectorAll('[data-work-end]')) {
    const ms = (Number(countdown.dataset.workEnd) - state.tick) * TICK_MS - credit
    const seconds = Math.max(0, Math.ceil(ms / 1000))
    const remaining = Math.floor(seconds / 60) + ' 分 ' + String(seconds % 60).padStart(2, '0') + ' 秒'
    if (countdown.textContent !== remaining) countdown.textContent = remaining
  }
}

function render({ centerAppointment = false } = {}) {
  stopDrawing?.()
  tasks = state.opened ? worklist(state) : []
  if (locatedAppointment && locatedAppointment.key !== inspected) locatedAppointment = null
  const focused = document.activeElement
  const keepFocus = focused instanceof HTMLButtonElement && view.contains(focused) ? { ...focused.dataset } : null
  const detailOpen = view.querySelector('.floor-details')?.open
  const oldPanel = view.querySelector('.stage-sheet')
  const oldCamera = view.querySelector('.shop-camera')
  const scroll = oldPanel?.querySelector('.desk')?.scrollTop
  navigation.querySelectorAll('[data-page]').forEach((tab) => {
    if (tab.dataset.page === page) tab.setAttribute('aria-current', 'page')
    else tab.removeAttribute('aria-current')
  })
  clock.innerHTML = `<div><span>第 ${dayOf(state.tick)} 个营业日</span><b data-clock-time></b></div>
    <span class="clock-status ${state.paused ? 'paused' : ''}"><i></i>${state.opened ? state.paused ? '暂停' : '营业中' : '筹备中'}</span>
    <span class="cash" aria-label="可用资金 ${money(state.cash)}">${money(state.cash)}</span>`
  const model = page === 'overview' ? describeScene(state, selectedShop) : null
  const pages = { network, appointments, records, guide }
  view.innerHTML = model ? overview(model) : pages[page]()
  updateClock()
  view.setAttribute('aria-busy', 'false')
  const newPanel = view.querySelector('.stage-sheet')
  const camera = view.querySelector('.shop-camera')
  attachCamera(camera,centerAppointment ? camera?.querySelector('[data-located]') : null)
  if (camera && focused === oldCamera) camera.focus({ preventScroll: true })
  if (oldPanel && newPanel?.dataset.panel === oldPanel.dataset.panel) newPanel.querySelector('.desk').scrollTop = scroll
  if (detailOpen && view.querySelector('.floor-details')) view.querySelector('.floor-details').open = true
  const film = clip?.page===page && clip?.shop===selectedShop ? clip : null
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  if (model) stopDrawing = mountScene(view.querySelector('#shop-ground'), view.querySelector('#shop-scene'), model, film, frameLabel, reduced)
  else if (page === 'network') stopDrawing = mountMap(view.querySelector('#network-map'), film, reduced)
  if (reduced && film && clipFrame(film, performance.now())) {
    frameLabel({ event: film.steps.at(-1).event, replay: film.replay })
    const caption = view.querySelector('[data-playing]')
    setTimeout(()=>{ if (caption?.isConnected) caption.hidden = true },3000)
  }
  if (keepFocus) {
    const target = [...view.querySelectorAll('button')].find((button) =>
      Object.keys(keepFocus).length > 0 && Object.entries(keepFocus).every(([key, value]) => button.dataset[key] === value))
    target?.focus({ preventScroll: true })
  }
}

function showNewBusiness(previous, result) {
  if (!previous || result.catchUp || !['overview','network'].includes(page)) return
  const fresh = state.events.filter((event)=>event.id>previous.sequence && event.visual)
  if (page === 'network') {
    const route = fresh.find((event)=>hasRoute(event) && event.visual.kind!=='partsSent')
    if (route) play([route])
    return
  }
  const visible = fresh.filter(({shop,visual})=>shop===selectedShop && !['partsSent','handoff'].includes(visual.kind)).reverse()
  if (visible.length) play(visible,false,describeScene(previous,selectedShop))
}

async function performRequest(nextAction) {
  try {
    const previous = state
    const result = await loadGame(nextAction)
    state = result.state
    if (clip && !clip.replay && previous?.paused !== state.paused) {
      const now = performance.now()
      if (state.paused) clip.pausedAt = now
      else if (clip.pausedAt !== undefined) {
        clip.start += now - clip.pausedAt
        delete clip.pausedAt
      }
    }
    if (!previous) lesson = readLesson(state.opened)
    else if (!previous.opened && state.opened && lesson === 0) changeLesson(1)
    if (result.catchUp) {
      catchUp = result.catchUp
      summaryOpen = true
      if (page==='overview' && !nextAction) {
        collapsed = false
        inspected = null
        clip = null
        trail.length = 0
      }
    }
    if (result.error) showMessage(result.error)
    if (nextAction && !result.error) {
      if (nextAction.type==='early') showMessage('顾客已提前入店，正在接待')
      if (nextAction.type === 'branch') {
        page = 'overview'
        selectedShop = nextAction.shop
        inspected = null
        catchUp = null
        summaryOpen = false
        trail.length = 0
        showMessage(labels[nextAction.shop] + '已开业')
      }
      if (nextAction.type === 'part') {
        const job = state.jobs.find(j=>j.id===nextAction.job)
        showMessage('已安排送件 · '+(job.rebooked?'取车改约至 '+moment(job.promise):'保留原取车时间'))
      }
      if (nextAction.type === 'schedule') {
        editingAppointment = null
        const job = state.jobs.find(j=>j.id===nextAction.job)
        showMessage('已约好 ' + moment(nextAction.at) + (job.rebooked?' · 提车改至 '+moment(job.promise):''))
      }
      if (nextAction.type === 'guide') {
        if (lesson===1) changeLesson(2)
        showMessage('顾问已记下需求，试驾后会反馈顾客意向')
      }
      if (nextAction.type === 'invite') {
        const lead = state.jobs.find(job=>job.id>previous.sequence && job.invited && job.shop===nextAction.shop)
        if (lead && inspected==='invite') inspected = 'job:'+lead.id
        showMessage((lead?.customer ?? '顾客')+'已接受邀约，安排已加入预约表')
      }
      if (nextAction.type === 'stock') {
        inspected = 'garage:' + nextAction.vehicle
        if (trail.at(-1)?.inspected === inspected) trail.pop()
        showMessage('已订购 '+VEHICLES[nextAction.vehicle].name+' · '+moment(vehicleOffer(state,nextAction.vehicle).eta)+' 到店')
      }
      if (nextAction.type === 'bay') {
        if (lesson===2) changeLesson(3)
        showMessage('已优先安排 ' + (nextAction.bay+1) + ' 号维修台')
      }
      if (nextAction.type === 'policy') showMessage(state.policies[nextAction.policy]?'已交给店员自动处理':'已改为手动安排')
      if (nextAction.type === 'upgrade') {
        const option = shopUpgrade(state,nextAction.shop,nextAction.resource)
        if (selectedShop===nextAction.shop && inspected==='upgrade:'+nextAction.resource) inspected = nextAction.resource
        if (trail.at(-1)?.inspected === inspected) trail.pop()
        showMessage(option.area+'扩建完成')
      }
    }
    if (nextAction || previous?.revision !== state.revision || result.catchUp) {
      showNewBusiness(previous, result)
      render()
      if (previous && !result.catchUp && !result.error) transactionFeedback(previous,state,nextAction,money)
      if (nextAction && !result.error) highlightAction(nextAction)
      if (['open','branch'].includes(nextAction?.type) && !result.error) window.scrollTo({ top: 0 })
      if (page === 'appointments' && nextAction?.type === 'schedule' && !result.error) {
        view.querySelector('[data-edit-appointment="' + nextAction.job + '"]')?.focus()
      }
    }
  } catch (error) {
    console.error(error)
    if (state) showMessage('存档暂时不可用，请稍后重试。')
    else {
      view.setAttribute('aria-busy', 'false')
      view.innerHTML = '<p class="loading">浏览器暂时无法打开存档。允许此网站存储数据后，重新加载页面。</p>'
    }
  } finally {
    pendingRequests -= 1
  }
}

function synchronize(nextAction) {
  if (!nextAction && pendingRequests > 0) return
  if (nextAction && pendingRequests && pendingAction) return
  if (nextAction) pendingAction = true
  pendingRequests += 1
  requestQueue = requestQueue.then(() => performRequest(nextAction)).finally(() => {
    if (nextAction) pendingAction = false
  })
}

let pickedSpot = null
function rememberPanel() {
  const heading = view.querySelector('.stage-sheet h2')
  const label = page === 'appointments' ? '预约表' : page === 'records' ? '经营记录' : summaryOpen ? '回店摘要' :
    page === 'network' ? '区域地图' : document.activeElement?.closest('.floor-details') ? '业务和库存' : heading?.textContent ?? '现场'
  const active = document.activeElement
  const focus = active instanceof HTMLButtonElement ? { ...active.dataset } : null
  trail.push({ page, selectedShop, inspected, locatedAppointment, editingAppointment, summaryOpen, pickedSpot,
    label, focus, scroll:window.scrollY, panelScroll:view.querySelector('.stage-sheet .desk')?.scrollTop || 0 })
  if (trail.length > 10) trail.shift()
}

function showPrevious() {
  const prev = trail.pop()
  if (!prev) return closeInspection()
  ;({page,selectedShop,inspected,locatedAppointment,editingAppointment,summaryOpen,pickedSpot} = prev)
  clip = null
  collapsed = false
  render()
  const panel = view.querySelector('.stage-sheet .desk')
  if (panel) panel.scrollTop = prev.panelScroll
  window.scrollTo(0,prev.scroll)
  if (prev.focus && Object.keys(prev.focus).length) {
    const trigger = [...view.querySelectorAll('button')].find(button =>
      Object.keys(button.dataset).length===Object.keys(prev.focus).length &&
      Object.entries(prev.focus).every(([key,value])=>button.dataset[key]===value))
    trigger?.focus({preventScroll:true})
  }
}

function closeInspection() {
  if (trail[0]?.page && trail[0].page !== 'overview') {
    trail.length = 1
    return showPrevious()
  }
  const prior = inspected
  trail.length = 0
  inspected = null
  summaryOpen = false
  render()
  const trigger = [...view.querySelectorAll('[data-inspect]')].find(button => button.dataset.inspect===prior)
  trigger?.focus({ preventScroll:true })
}

function showPanel(next, { shop = selectedShop, location, remember = true, center = true, spot = null } = {}) {
  if (remember) rememberPanel()
  else trail.length = 0
  if (page!=='overview' || shop!==selectedShop) clip=null
  page = 'overview'
  selectedShop = shop
  inspected = next
  pickedSpot = spot
  editingAppointment = null
  collapsed = false
  summaryOpen = false
  const job = next?.startsWith('job:') && state.jobs.find(j=>j.id===Number(next.slice(4)))
  locatedAppointment = next && center ? { key:next, location: location ?? (job ? jobLocation(job) : null) } : null
  render({ centerAppointment:center })
  if (center) {
    window.scrollTo({ top:0 })
    const target = view.querySelector('[data-located]:not([hidden])') ?? view.querySelector('.inspector h2')
    target?.focus({ preventScroll:true })
  }
}

function locateJob(id, location) {
  const job = state.jobs.find(j => j.id === Number(id))
  if (!job || (location && job.completed !== null)) {
    showMessage('这项预约已办理完毕，请查看经营记录')
    return
  }
  showPanel('job:' + job.id, {shop:job.shop, location})
}

function highlightAction(item) {
  let key = {guide:'sales',part:'parts',invite:'sales',stock:'garage',upgrade:item.resource,bay:'bay:'+item.bay}[item.type]
  if (!key) return
  if (key==='sales') key = 'showroom'
  const target = [...view.querySelectorAll('.scene-spot')].find(el=>el.dataset.zone===key || el.dataset.inspect===key)
  target?.classList.add('action-focus')
}

function hintFor(target) {
  const tooltip = view.querySelector('.spot-tooltip')
  if (!tooltip) return
  if (!target || target.hidden || target.closest('.dragging')) {
    tooltip.hidden = true
    return
  }
  tooltip.textContent = target.dataset.hint || target.getAttribute('aria-label')
  tooltip.hidden = false
  const stage = target.closest('.shop-stage').getBoundingClientRect()
  const b = target.getBoundingClientRect()
  const x = Math.min(stage.width-tooltip.offsetWidth-6,Math.max(6,b.left+b.width/2-stage.left-tooltip.offsetWidth/2))
  let y = b.top-stage.top-tooltip.offsetHeight-10
  if (y<5) y = b.bottom-stage.top+6
  tooltip.style.left = x+'px'
  tooltip.style.top = Math.min(stage.height-tooltip.offsetHeight-5,y)+'px'
}

view.addEventListener('pointerover',event => {
  if (event.pointerType==='mouse' && !event.buttons) hintFor(event.target.closest('.scene-spot'))
})
view.addEventListener('pointerout',event => {
  if (event.target.closest('.scene-spot')) hintFor(null)
})
for (const name of ['pointerdown','wheel','focusout']) view.addEventListener(name,() => hintFor(null),{passive:true})
view.addEventListener('focusin', event => {
  if (event.target.matches('.scene-spot:focus-visible')) hintFor(event.target)
})
view.addEventListener('change',event => {
  if (event.target.matches('[data-shop-switch]')) showPanel(null,{shop:event.target.value,remember:false})
})
document.addEventListener('pointerdown',unlockSound,{passive:true})

function changeLesson(step) {
  lesson = step
  saveLesson(step)
}

function handleTutorial(name) {
  if (name === 'restart') {
    changeLesson(state.opened ? 1 : 0)
    showPanel(null,{shop:'hub',remember:false})
    return
  }
  if (name === 'locate') {
    if (lesson===0) {
      view.querySelector('[data-act="open"]')?.focus()
      return
    }
    const job = lessonJob()
    let key = 'parts'
    if (lesson===1) key = job ? 'job:'+job.id : 'sales'
    if (lesson===2) {
      const bay = jobsInSlots(state,'hub','repair').indexOf(null)
      key = job && bay>=0 ? 'bay:'+bay : 'repair'
    }
    if (!job && lesson===1) changeLesson(2)
    else if (lesson===2 && key==='repair') changeLesson(3)
    showPanel(key,{remember:false})
    const panel = view.querySelector('.stage-sheet')
    if (panel?.getBoundingClientRect().bottom > innerHeight) panel.scrollIntoView({block:'nearest'})
    return
  }
  changeLesson(null)
  showPanel(null,{remember:false})
}

document.addEventListener('click', (event) => {
  if (!state) return
  const button = event.target.closest('button')
  const row = event.target.closest('[data-appointment-job]')
  if (row && (!button || button.hasAttribute('data-locate-appointment'))) {
    locateJob(row.dataset.appointmentJob,row.dataset.location)
    return
  }
  if (!button) return
  const data = button.dataset
  if (data.tutorial) {
    handleTutorial(data.tutorial)
  } else if (data.back !== undefined) {
    showPrevious()
  } else if (data.focusJob) {
    locateJob(data.focusJob)
  } else if (data.task) {
    showPanel(data.task,{ shop:data.shop })
  } else if (data.collapse !== undefined) {
    collapsed = !collapsed
    view.querySelector('.stage-sheet').classList.toggle('collapsed',collapsed)
    button.textContent = collapsed?'展开':'收起'
    button.setAttribute('aria-expanded',String(!collapsed))
  } else if (data.summary) {
    trail.length = 0
    inspected = null
    summaryOpen = data.summary==='open'
    collapsed = false
    render()
    window.scrollTo(0,0)
  } else if (data.sound !== undefined) {
    toggleSound()
    button.textContent = soundEnabled()?'音效开':'音效关'
    button.setAttribute('aria-pressed',String(soundEnabled()))
  } else if (data.page) {
    page = data.page
    editingAppointment = null
    trail.length = 0
    if (page==='overview' && !state.stores[selectedShop]) selectedShop='hub'
    clip = null
    inspected = null
    collapsed = false
    render()
    window.scrollTo({ top: 0 })
    navigation.querySelector('[aria-current="page"]')?.focus({ preventScroll: true })
  } else if (data.enter && data.inspect) {
    showPanel(data.inspect,{ shop:data.enter })
  } else if (data.pick || data.enter) {
    selectedShop = data.pick ?? data.enter
    inspected = null
    trail.length = 0
    summaryOpen = false
    collapsed = false
    clip = null
    if (state.stores[selectedShop] || selectedShop==='hub') page='overview'
    render()
    if (page==='overview') window.scrollTo({ top: 0 })
  } else if (data.editAppointment !== undefined) {
    const jobId = Number(data.editAppointment)
    editingAppointment = editingAppointment === jobId ? null : jobId
    render()
  } else if (data.inspect) {
    const fromScene = button.classList.contains('scene-spot')
    const same = !fromScene || button.getAttribute('aria-pressed')==='true'
    if (data.inspect==='close' || (data.inspect===inspected && !collapsed && same)) closeInspection()
    else if (trail.at(-1)?.inspected===data.inspect && !fromScene) showPrevious()
    else showPanel(data.inspect,{remember:!fromScene,center:!fromScene,spot:fromScene?button.getAttribute('aria-label'):null})
  } else if (data.replay) {
    const played = state.events.find(entry=>entry.id===Number(data.replay))
    if (played?.visual) viewEvent(played)
  } else if (data.pending !== undefined) {
    const next = waitingForParts(state)[0]
    if (next) showPanel('parts:'+next.id,{shop:next.shop})
  } else if (data.setting) {
    selection[data.setting] = data.value
    render()
  } else if (data.act==='stock') {
    showPanel('buy:'+data.vehicle)
  } else if (data.act) {
    const type = data.act==='confirm-stock'?'stock':data.act
    synchronize({ ...data, ...selection, type, job:Number(data.job), at:Number(data.at), bay:Number(data.bay),
      capacity:data.capacity===undefined?undefined:Number(data.capacity) })
  }
})
document.addEventListener('keydown', (event) => {
  if (event.key==='Escape' && inspected) showPrevious()
})

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') synchronize()
})
window.addEventListener('pageshow', (event) => { if (event.persisted) synchronize() })
setInterval(() => {
  if (!state || document.visibilityState !== 'visible') return
  const now = Date.now()
  const credit = clockCredit(state, now)
  updateClock(credit)
  if (credit >= TICK_MS || now-state.wall >= STORAGE_REFRESH_MS) synchronize()
}, 500)
synchronize()
