import {
  BRANCHES, DAY_TICKS, MINUTES_PER_TICK, PARTS, SITES, TEAMS, TICK_MS,
  clockCredit, dayOf, expansion, fixedCost, jobAppointments, jobBilling, jobStatus, jobTiming, jobTitle, moment, needsPart, openingCost, partOptions,
  scheduleChoices, timeOf, waitingForParts,
} from './game.mjs?v=8'
import { loadGame } from './storage.mjs?v=8'
import { drawMap } from './map.mjs?v=4'
import { SCENE_HEIGHT, SCENE_WIDTH, appointmentSpot, clipFrame, describeScene, hasRoute, makeClip, motionTitle, mountScene, replayable } from './scene.mjs?v=12'
import { VEHICLES, vehicleImage } from './vehicles.mjs?v=4'
import { LESSONS, readLesson, saveLesson } from './tutorial.mjs?v=7'

const view = document.querySelector('#view')
const clock = document.querySelector('#clock')
const message = document.querySelector('#message')
const navigation = document.querySelector('.navigation')
const currency = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', maximumFractionDigits: 0 })
const money = (amount) => currency.format(amount)
const labels = { hub: '全功能店', retail: '零售中心', service: '服务中心' }
const axes = { hub: '33% 42%', retail: '74% 34%', service: '62% 72%' }
const selection = { site: 'avenue', team: 'balanced' }
const STORAGE_REFRESH_MS = 12_000
let state
let page = 'overview'
let selectedShop = 'hub'
let inspected = null
let editingAppointment = null
let locatedAppointment = null
let zoomedShop = null
let cameraDrag = null
let suppressSceneClick = false
let clip = null
let stopDrawing
let catchUp
let pendingRequests = 0
let requestQueue = Promise.resolve()
let noticeTimer
let lesson = null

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
  return `<section class="desk inspector" aria-label="现场详情">
    <div class="sheet-heading"><h2>${title}</h2><button type="button" class="close-sheet" aria-label="收起详情" data-inspect="close">×</button></div>
    ${detail ? '<p class="desk-intro">' + detail + '</p>' : ''}
    ${content}
  </section>`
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
    const garage = selectedShop === 'hub' ? 'data-inspect="garage"' : 'data-enter="hub" data-inspect="garage"'
    return sheet(vehicle.name, vehicle.power + ' · ' + vehicle.shape,
      portrait + '<button type="button" class="button sheet-link" ' + garage + '>前往待售车库</button>')
  }
  const stock = state.vehicles[id]
  const arrival = state.shipments.find((item) => item.vehicle === id)
  const inventory = `<p class="desk-intro">库存 ${stock} 台 · 进一台花 ${money(vehicle.cost)}。${arrival ?
    '还有一台预计 ' + moment(arrival.eta) + ' 到店。' : ''}</p>`
  const purchase = !arrival ?
    action('stock', '进一台', 'data-vehicle="' + id + '"', 'primary') : ''
  return sheet('待售车库 · ' + vehicle.name, vehicle.power + ' · ' + vehicle.shape,
    portrait + inventory + purchase +
    '<div><button type="button" class="button sheet-link" data-inspect="garage">返回待售车库</button></div>')
}

function jobSheet(job) {
  if (!job) return sheet('车辆详情', '', '<p class="quiet">这笔业务已结束，可以在经营记录查看。</p>')
  const status = jobStatus(state, job)
  const leadOrTest = ['lead', 'test'].includes(job.stage)
  const timing = jobTiming(job)
  const work = timing ? `<div class="work-progress">
    <p>本步骤还剩 <b data-work-end="${timing.end}"></b><small>（现实时间）</small></p>
    ${progressMeter('当前办理进度', timing.start, timing.end)}
  </div>` : ''
  let link = ''
  if (needsPart(state, job) || job.eta !== null) {
    link = `<button type="button" class="text-button" data-inspect="parts:${job.id}">前往零件库</button>`
  }
  if (job.stage === 'delivery' && job.completed === null && !timing && !state.vehicles[job.vehicle]) {
    link = `<button type="button" class="text-button" data-inspect="garage:${job.vehicle}">前往待售车库</button>`
  }
  if (job.completed !== null) {
    const event = state.events.find((entry) => entry.visual?.job === job.id && replayable(entry))
    if (event) link = `<button type="button" class="text-button" data-replay="${event.id}">回看办理过程 ▷</button>`
  }
  return sheet(job.customer, (job.part?VEHICLES[job.vehicle].name+' · ':'') + jobTitle(job) + ' · ' + status,
    link + '<div class="model-portrait job-portrait">' + modelPhoto(job.vehicle) + '</div>' +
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
    ${jobs.length ? `<ul class="job-list">${jobs.slice(0, 9).map((job) => `<li>
      <div><b>${jobTitle(job)}</b><small>${job.customer}${job.benefit ? ' · ' + job.benefit : ''}</small></div>
      <div class="job-next"><span>${jobStatus(state, job)}</span>${jobPayment(job)}</div>
    </li>`).join('')}</ul>` : '<p class="quiet">当前预约已处理。营业时间推进后会有新业务。</p>'}
  </section>`
}

function eventList(events, { detailed = true } = {}) {
  if (!events.length) return '<p class="quiet">开业后，这里会记下顾客提车、修好取车和零件送到的时间。</p>'
  return '<ol class="event-list">' + events.map((event) => `
    <li class="event ${event.type}">
      <i aria-hidden="true"></i>
      <div><time>${event.type==='daily' ? '第 '+dayOf(event.tick-1)+' 日 17:00 · 各门店' : moment(event.tick)+' · '+labels[event.shop]}</time>
      <b>${event.title}</b>${detailed ? '<p>' + event.detail + '</p>' + eventMoney(event) : ''}
      ${replayable(event) ? `<button type="button" class="text-button" data-replay="${event.id}">回放 ▷</button>` : ''}</div>
    </li>`).join('') + '</ol>'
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
    return `<li><span>${car.name}<small>进一台花 ${money(car.cost)}</small></span><b>${state.vehicles[key]} 台</b>
      ${arrival ? '<small>有车在路上</small>' : action('stock', '进一台',
        'data-vehicle="' + key + '" aria-label="进一台' + car.name + '，' + money(car.cost) + '"', 'small')}</li>`
  }) : Object.entries(shop.parts).map(([key, quantity]) => `<li>
    <span>${PARTS[key].name}<small>采购价 ${money(PARTS[key].cost)} / 件</small></span><b>${quantity} 件</b></li>`)
  const content = `<ul class="supply-list">${rows.join('')}</ul>
    ${inTransit.length ? '<ul class="transit-list" aria-label="正在送到店里的货">' + inTransit.map((item) =>
      '<li>' + (garage ? VEHICLES[item.vehicle].name + ' · 1 台' : PARTS[item.part].name + ' · ' + (item.amount ?? 1) + ' 件') +
      ' · ' + moment(item.eta) + ' 到店</li>').join('') + '</ul>' : ''}`
  return header ? `<section class="content-card"><div class="section-head"><h2>${garage?'待售车库':'零件库'}</h2></div>${content}</section>` : content
}

function partsSheet(jobs, jobId) {
  if (jobId !== undefined) {
    const job = jobs.find(({ id }) => id === jobId)
    const back = '<button type="button" class="button sheet-link" data-inspect="parts">返回零件库</button>'
    if (!job) return sheet('零件库', '这笔送件已结束。', back)
    const part = PARTS[job.part]
    const detail = job.customer + ' · ' + part.name
    if (needsPart(state, job)) {
      return sheet('零件库 · 安排送件', detail,
        `<div class="decision-options">${partOptions(state, job).map((option) =>
          action('part', `<span>${option.label}</span><span class="job-summary">
            <small>${moment(state.tick + option.ticks)} 到店</small>
            <small>${option.id === 'supplier' ? '支付零件款 ' + money(option.cost) :
              option.shippingFee ? '另付加急运费 ' + money(option.shippingFee) : '免运费'}</small></span>`,
            'data-job="' + job.id + '" data-method="' + option.id + '"', 'decision-option')).join('')}</div>` + back)
    }
    if (job.eta === null) return sheet('零件库', detail, '<p class="quiet">这辆车的零件已备齐。</p>' + back)
    const route = state.events.find((event) => event.visual?.job === job.id && event.visual.kind === 'partsSent' && hasRoute(event))
    return sheet('零件库 · 零件在路上', detail, `<p class="quiet">预计 ${moment(job.eta)} 到店。</p>` +
      (route ? `<button type="button" class="button sheet-link" data-replay="${route.id}">查看送件路线</button> ` : '') + back)
  }
  const requests = jobs.filter((job) => needsPart(state, job) || job.eta !== null)
  const list = requests.length ? '<h3 class="parts-queue-title">需要零件的车辆</h3><div class="sheet-list">' + requests.map((job) =>
    `<button type="button" class="button sheet-item" data-inspect="parts:${job.id}">
      <span><b>${job.customer}</b><small>${PARTS[job.part].name}</small></span><span>${job.eta === null ? '安排送件' : '查看到货'}</span>
    </button>`).join('') + '</div>' : ''
  return sheet('零件库', '查看库存、补货和送件。', inventory('parts') + list)
}

function policyToggle(key, title, detail, disabled = false) {
  return `<button type="button" class="policy-toggle" data-act="policy" data-policy="${key}" aria-pressed="${state.policies[key]}" ${disabled ? 'disabled' : ''}>
    <span><b>${title}</b><small>${detail}</small></span>
    <span class="switch" aria-hidden="true"></span>
  </button>`
}

function management() {
  const transferReady = state.totals.transfers > 0
  return `<p class="desk-intro">多店每日固定支出 ${money(fixedCost(state))}</p>
    ${policyToggle('replenish', '缺车或零件时自动买', '店员会留下够付三天开销的钱，再安排进货。')}
    ${policyToggle('transfer', '让店员从别店取零件', transferReady ?
      '别店有货时，店员会安排送货，并告诉车主何时能取车。' : '先由你安排一次送零件，等零件到店后就能开启。', !transferReady)}`
}

function fieldDetails(model) {
  if (!inspected) {
    const recent = state.events.filter((event) => event.shop === selectedShop).slice(0, 3)
    return `<section class="desk" aria-labelledby="shop-info"><h2 id="shop-info">门店近况</h2>
      <p class="desk-intro">点场景里的车辆或区域查看详情。</p>
      ` + (model.layout.garage ? '<button type="button" class="button" data-inspect="garage">待售车库</button>' : '') +
      (model.layout.parts ? '<button type="button" class="button" data-inspect="parts">零件库</button>' : '') +
      eventList(recent, { detailed: false }) + '<button type="button" class="text-button" data-page="records">查看经营记录 ↗</button></section>'
  }
  const { jobs } = model
  if (inspected.startsWith('job:')) {
    return jobSheet(state.jobs.find(({id})=>id===Number(inspected.split(':')[1])))
  }
  if (inspected === 'cars') return vehicleCatalog()
  if (inspected.startsWith('model:')) return modelDetails(inspected.slice(6))
  if (inspected.startsWith('garage:')) return modelDetails(inspected.slice(7), true)
  if (inspected === 'sales') {
    return sheet('看车和试驾', '点顾客查看接待进度。',
      groupJobs(jobs.filter(({stage})=>['lead','test','contract','handoff'].includes(stage)), '目前没有顾客等着试驾。有预约后会出现在这里。') +
      '<button type="button" class="button sheet-link" data-inspect="cars">看看店里有哪些车</button>')
  }
  if (inspected === 'delivery') {
    return sheet('顾客提车区', '新车到店、顾客付好款、店员检查完车辆后，就能交给顾客。',
      groupJobs(jobs.filter(({stage})=>stage==='delivery'),'现在没有人来提车。') +
      action('upgrade', '加一个提车位 · ' + money(20_000), 'data-shop="hub" data-resource="delivery"', 'sheet-link'))
  }
  if (inspected === 'garage') return sheet('待售车库', '查看库存、单车进价和到车时间。', inventory('garage'))
  if (inspected === 'parts') return partsSheet(jobs)
  if (inspected.startsWith('parts:')) return partsSheet(jobs, Number(inspected.slice(6)))
  if (inspected === 'staff') return sheet('交给店员做', '开启后，店员会按下面的安排自动处理，包括你离开的时候。', management())
  if (inspected === 'repair') {
    const bays = model.bays.map(({job},i) =>
      '<button type="button" class="sheet-item" data-inspect="' + (job?'job:'+job.id:'bay:'+i) + '">' +
      '<b>' + (i+1) + ' 号维修台</b><span>' + (job?job.customer+' · 维修中':'空闲') + '</span></button>').join('')
    return sheet('维修区', '选择维修台查看工单或安排车辆。', '<div class="sheet-list">' + bays + '</div>')
  }
  if (inspected === 'waiting') return sheet('等候区', '车辆在这里等零件或空闲的维修台。',
    groupJobs(model.waiting.map(({job})=>job),'现在没有在店等候的车辆。'))
  const bay = inspected.startsWith('bay:') ? Number(inspected.split(':')[1]) : null
  const repair = jobs.filter((job)=>job.stage==='intake'||(job.stage==='repair'&&job.until===null))
  if (bay === null) return sheet('维修登记', '店员在这里确认车主想做哪些检查、保养或维修。', groupJobs(repair,'现在没有车等着登记。'))
  const repairChoices = repair.length ? '<div class="sheet-list">' + repair.slice(0,6).map((job)=>
    action('bay', `<span><b>${job.customer}</b><small>${jobTitle(job)}</small></span>
      <span class="job-summary"><span>安排到这台</span>${jobPayment(job)}</span>`,
      'data-job="' + job.id + '" data-bay="' + bay + '"', 'sheet-item')).join('') + '</div>' :
    '<p class="quiet">这张维修台空着。车到店、零件齐了才能开工。</p>'
  const upgrade = selectedShop === 'hub' ? action('upgrade', '加一张维修台 · ' + money(24_000),
    'data-shop="hub" data-resource="repair"', 'sheet-link') : ''
  return sheet((bay+1) + ' 号维修台', '选一辆车，让技师在这里修。', repairChoices + upgrade)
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
  const missing = waitingForParts(state).length
  const last = state.events.find((event)=>event.shop===selectedShop&&replayable(event))
  const current = catchUp ?
    '你离开时 · 顾客提车 ' + catchUp.deliveries + ' 台 · 保养或修好 ' + catchUp.repairs + ' 台' :
    '顾客已提车 ' + state.totals.deliveries + ' 台 · 已保养或修好 ' + state.totals.repairs + ' 台'
  return `<div class="ribbon">
    <span>${current}</span>
    ${missing ? `<button type="button" class="button pending" data-pending>${missing} 辆车缺零件</button>` : ''}
    ${last ? `<button type="button" class="button" data-replay="${last.id}">回看刚才 ▷</button>` : ''}
    <button type="button" class="button" data-inspect="staff">交给店员做</button>
    <button type="button" class="button" data-inspect="cars">查看六款车</button>
  </div>`
}

function tutorialBand() {
  if (lesson === null || selectedShop !== 'hub') return ''
  const { title, text, button } = LESSONS[lesson]
  return `<section class="lesson" aria-labelledby="lesson-title">
    <span class="lesson-count" aria-label="新手教程第 ${lesson+1} 步，共 ${LESSONS.length} 步">${lesson+1} / ${LESSONS.length}</span>
    <div class="lesson-copy"><h2 id="lesson-title" tabindex="-1">${title}</h2><p>${text}</p></div>
    <div class="lesson-actions">
      <button type="button" class="button" data-tutorial="locate">${button}</button>
      ${lesson>0 ? `<button type="button" class="button primary" data-tutorial="next">${lesson===LESSONS.length-1?'完成教程':'下一步'}</button>` : ''}
      <button type="button" class="text-button" data-tutorial="skip">跳过</button>
    </div>
  </section>`
}

function overview(model) {
  const panel = model.open ? fieldDetails(model) : openShop()
  const title = model.open ? state.stores[selectedShop].name : '开起第一家店'
  const zoomed = model.open && zoomedShop === selectedShop
  const destination = locatedAppointment && appointmentSpot(model, locatedAppointment)
  const markers = model.targets.map((spot) => {
    const { key, label, name, status, x, y, repair, secondary, zone, zoneWidth } = spot
    return `
    <button type="button" data-inspect="${key}" aria-label="${name}" aria-pressed="${inspected===key}"
      ${repair?'data-repair':''}
      ${zone?'data-zone="'+zone+'"':''}
      ${spot === destination ? 'data-located' : ''}
      class="scene-spot ${status} ${label?'labelled':''} ${secondary?'secondary-spot':''} ${selectedShop==='hub' && ((lesson===1 && zone==='showroom') || (lesson===2 && (zone==='repair'||repair)) || (lesson===3 && zone==='parts'))?'guided-target':''}"
      style="--x:${x}%;--y:${y}%${zone?';--zone-width:'+zoneWidth+'%':''}">
      ${label ? '<span>' + label + '</span>' : ''}
    </button>`
  }).join('')
  return `<section class="stage-card" aria-labelledby="stage-name">
    ${tutorialBand()}
    <div class="stage-layout" style="--scene-ratio:${SCENE_WIDTH} / ${SCENE_HEIGHT}">
    <div class="shop-stage">
      <div class="shop-camera${zoomed ? ' zoomed' : ''}" data-shop="${selectedShop}"${zoomed ? ' tabindex="0" role="region" aria-label="门店画面，拖动或用方向键移动"' : ''}>
        <div class="shop-world">
          <canvas id="shop-ground" width="${SCENE_WIDTH}" height="${SCENE_HEIGHT}" aria-hidden="true"></canvas>
          <canvas id="shop-scene" width="${SCENE_WIDTH}" height="${SCENE_HEIGHT}" aria-hidden="true"></canvas>
          <div class="scene-spots">${markers}</div>
        </div>
      </div>
      <div class="stage-title">
        <h1 id="stage-name">${title}</h1>
        <p>${zoomed ? '按住画面拖动，点车辆或地面标识查看详情' : model.open ? '点车辆或地面标识查看详情' : '先选店址，决定能同时接待多少辆车'}</p>
      </div>
      <div class="motion-caption" data-playing hidden role="status"></div>
      ${model.open ? `<button type="button" class="button scene-zoom" data-zoom aria-pressed="${zoomed}">${zoomed ? '恢复全景' : '放大画面'}</button>` : ''}
    </div>
    <aside class="stage-sheet" data-panel="${selectedShop}:${inspected ?? 'overview'}" aria-label="门店信息">${panel}</aside>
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
    ${times.map(time => action('schedule', moment(time),
      'data-job="' + job.id + '" data-at="' + time + '" aria-label="确认' + job.customer + title + ' ' + moment(time) + '"')).join('')}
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
    ${entries.map(([title, detail, url, source]) => `<article class="content-card guide-card">
      <h2>${title}</h2><p>${detail}</p><a href="${url}" target="_blank" rel="noopener noreferrer">${source} ↗</a></article>`).join('')}
    <article class="content-card guide-card"><h2>离店与回店</h2>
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
  if (locatedAppointment && locatedAppointment.key !== inspected) locatedAppointment = null
  const focused = document.activeElement
  const keepFocus = focused instanceof HTMLButtonElement && view.contains(focused) ? { ...focused.dataset } : null
  const detailOpen = view.querySelector('.floor-details')?.open
  const oldPanel = view.querySelector('.stage-sheet')
  const oldCamera = view.querySelector('.shop-camera.zoomed')
  const cameraPosition = oldCamera ? [oldCamera.scrollLeft, oldCamera.scrollTop] : null
  const scroll = oldPanel?.firstElementChild.scrollTop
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
  const camera = view.querySelector('.shop-camera.zoomed')
  if (camera) {
    if (!centerAppointment && oldCamera?.dataset.shop === camera.dataset.shop) {
      camera.scrollTo(...cameraPosition)
    } else {
      const destination = camera.querySelector('[data-located]')?.getBoundingClientRect()
      const bounds = camera.getBoundingClientRect()
      camera.scrollTo(
        destination ? camera.scrollLeft + destination.x - bounds.x + (destination.width - bounds.width)/2 : (camera.scrollWidth - bounds.width)/2,
        destination ? camera.scrollTop + destination.y - bounds.y + (destination.height - bounds.height)/2 : (camera.scrollHeight - bounds.height)/2,
      )
    }
    if (cameraDrag?.shop === selectedShop && cameraDrag.moved) camera.classList.add('dragging')
    if (oldCamera && focused === oldCamera) camera.focus({ preventScroll: true })
  }
  if (oldPanel && newPanel?.dataset.panel === oldPanel.dataset.panel) newPanel.firstElementChild.scrollTop = scroll
  if (detailOpen && view.querySelector('.floor-details')) view.querySelector('.floor-details').open = true
  const film = clip?.page===page && clip?.shop===selectedShop ? clip : null
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  if (model) stopDrawing = mountScene(view.querySelector('#shop-ground'), view.querySelector('#shop-scene'), model, film, frameLabel, reduced)
  else if (page === 'network') stopDrawing = mountMap(view.querySelector('#network-map'), film, reduced)
  if (reduced && film && clipFrame(film, performance.now())) {
    frameLabel({ event: film.steps.at(-1).event, replay: film.replay })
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
    if (result.catchUp) catchUp = result.catchUp
    else if (previous && previous.tick !== state.tick) catchUp = null
    if (result.error) showMessage(result.error)
    if (nextAction && !result.error) {
      if (nextAction.type === 'branch') {
        page = 'overview'
        selectedShop = nextAction.shop
        inspected = null
        catchUp = null
        showMessage(labels[nextAction.shop] + '已开业')
      }
      if (nextAction.type === 'part') {
        showMessage('已安排送零件，店员会通知车主取车时间')
      }
      if (nextAction.type === 'schedule') {
        editingAppointment = null
        showMessage('已约好 ' + moment(nextAction.at))
      }
      if (nextAction.type === 'bay') showMessage('已安排在 ' + (nextAction.bay+1) + ' 号维修台')
    }
    if (nextAction || previous?.revision !== state.revision || result.catchUp) {
      showNewBusiness(previous, result)
      render()
      if (nextAction?.type==='branch' && !result.error) window.scrollTo({ top: 0 })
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
  pendingRequests += 1
  requestQueue = requestQueue.then(() => performRequest(nextAction))
}

function setInspection(next) {
  const prior = inspected
  inspected = next
  render()
  if (!next && prior) {
    const trigger = [...view.querySelectorAll('[data-inspect]')].find((button)=>button.dataset.inspect===prior)
    trigger?.focus({ preventScroll: true })
  }
}

function locateAppointment({ appointmentJob, location }) {
  const job = state.jobs.find(({ id }) => id === Number(appointmentJob))
  if (!job || job.completed !== null) {
    showMessage('这项预约已办理完毕')
    return
  }
  page = 'overview'
  selectedShop = job.shop
  inspected = 'job:' + job.id
  locatedAppointment = { key: inspected, location }
  editingAppointment = null
  clip = null
  render({ centerAppointment: true })
  window.scrollTo({ top: 0 })
  view.querySelector('[data-located]')?.focus({ preventScroll: true })
}

document.addEventListener('pointerdown', (event) => {
  if (!event.isPrimary || event.button !== 0) return
  suppressSceneClick = false
  const camera = event.target.closest('.shop-camera.zoomed')
  cameraDrag = camera ? {
    shop: camera.dataset.shop, pointer: event.pointerId, x: event.clientX, y: event.clientY,
    left: camera.scrollLeft, top: camera.scrollTop, moved: false,
  } : null
})

document.addEventListener('pointermove', (event) => {
  if (cameraDrag?.pointer !== event.pointerId) return
  const camera = view.querySelector('.shop-camera.zoomed')
  if (camera?.dataset.shop !== cameraDrag.shop) return
  const dx = event.clientX - cameraDrag.x
  const dy = event.clientY - cameraDrag.y
  if (!cameraDrag.moved) {
    if (Math.hypot(dx, dy) < 6) return
    cameraDrag.moved = true
    suppressSceneClick = true
    view.setPointerCapture(event.pointerId)
    camera.classList.add('dragging')
  }
  camera.scrollTo(cameraDrag.left - dx, cameraDrag.top - dy)
})

function endCameraDrag(event) {
  if (cameraDrag?.pointer !== event.pointerId) return
  view.querySelector('.shop-camera.dragging')?.classList.remove('dragging')
  cameraDrag = null
}

document.addEventListener('pointerup', endCameraDrag)
document.addEventListener('pointercancel', endCameraDrag)
view.addEventListener('lostpointercapture', (event) => {
  if (event.target === view) endCameraDrag(event)
})

function changeLesson(step) {
  lesson = step
  saveLesson(step)
}

function handleTutorial(action) {
  if (action === 'restart') {
    page = 'overview'
    selectedShop = 'hub'
    inspected = null
    changeLesson(state.opened ? 1 : 0)
    render()
    window.scrollTo({ top: 0 })
    view.querySelector('#lesson-title')?.focus({ preventScroll: true })
    return
  }
  if (action === 'locate') {
    const selectors = ['[data-act="open"]', '[data-inspect="sales"]', '[data-repair]', '[data-inspect="parts"]']
    const target = view.querySelector(selectors[lesson])
    if (!target) return
    if (lesson > 0) {
      setInspection(target.dataset.inspect)
      const details = view.querySelector('.inspector')
      if (details && details.getBoundingClientRect().bottom > innerHeight) {
        details.scrollIntoView({ block: 'nearest' })
      }
      details?.querySelector('h2')?.focus({ preventScroll: true })
    } else {
      target.focus()
    }
    return
  }
  const next = action === 'next' && lesson+1 < LESSONS.length ? lesson+1 : null
  changeLesson(next)
  inspected = null
  render()
  const focus = next === null ? view.querySelector('.scene-spot, [data-act="open"]') : view.querySelector('#lesson-title')
  focus?.focus({ preventScroll: next === null })
}

document.addEventListener('click', (event) => {
  if (!state) return
  const button = event.target.closest('button')
  if (suppressSceneClick && event.detail > 0 && button?.matches('.scene-spot')) return
  const row = event.target.closest('[data-appointment-job]')
  if (row && (!button || button.hasAttribute('data-locate-appointment'))) {
    locateAppointment(row.dataset)
    return
  }
  if (!button) return
  const data = button.dataset
  if (data.tutorial) {
    handleTutorial(data.tutorial)
  } else if (data.page) {
    page = data.page
    editingAppointment = null
    if (page==='overview' && !state.stores[selectedShop]) selectedShop='hub'
    clip = null
    inspected = null
    render()
    window.scrollTo({ top: 0 })
    navigation.querySelector('[aria-current="page"]')?.focus({ preventScroll: true })
  } else if (data.pick || data.enter) {
    selectedShop = data.pick ?? data.enter
    inspected = data.inspect ?? null
    clip = null
    if (state.stores[selectedShop] || selectedShop==='hub') page='overview'
    render()
    if (page==='overview') window.scrollTo({ top: 0 })
  } else if (data.zoom !== undefined) {
    zoomedShop = zoomedShop === selectedShop ? null : selectedShop
    render()
  } else if (data.editAppointment !== undefined) {
    const jobId = Number(data.editAppointment)
    editingAppointment = editingAppointment === jobId ? null : jobId
    render()
  } else if (data.inspect) {
    setInspection(data.inspect==='close' || data.inspect===inspected ? null : data.inspect)
  } else if (data.replay) {
    const played = state.events.find(({id})=>id===Number(data.replay))
    if (played?.visual) viewEvent(played)
  } else if (data.pending !== undefined) {
    const next = waitingForParts(state)[0]
    if (next) {
      if (next.shop!==selectedShop) clip=null
      page='overview'
      selectedShop=next.shop
      inspected='parts:'+next.id
      render()
    }
  } else if (data.setting) {
    selection[data.setting] = data.value
    render()
  } else if (data.act) {
    synchronize({ ...data, ...selection, type: data.act, job: Number(data.job), at: Number(data.at), bay: Number(data.bay) })
  }
})
document.addEventListener('keydown', (event) => {
  if (event.key==='Escape' && inspected) setInspection(null)
  if (!event.target.matches('.shop-camera.zoomed')) return
  const offset = { ArrowLeft: [-64, 0], ArrowRight: [64, 0], ArrowUp: [0, -64], ArrowDown: [0, 64] }[event.key]
  if (offset) {
    event.preventDefault()
    event.target.scrollBy(...offset)
  }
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
