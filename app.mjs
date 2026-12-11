import {
  BRANCHES, DAY_TICKS, MINUTES_PER_TICK, PARTS, SITES, TEAMS, TICK_MS, VEHICLES,
  clockCredit, dayOf, expansion, fixedCost, jobStatus, jobTiming, jobTitle, moment, openingCost, partOptions,
  scheduleChoices, timeOf, waitingForParts,
} from './game.mjs?v=3'
import { loadGame } from './storage.mjs?v=3'
import { drawMap } from './map.mjs?v=3'
import { SCENE_HEIGHT, SCENE_WIDTH, clipFrame, describeScene, hasRoute, motionTitle, mountScene, replayable } from './scene.mjs?v=3'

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
let clip = null
let stopDrawing
let lastTransfer
let catchUp
let pendingRequests = 0
let requestQueue = Promise.resolve()
let noticeTimer

function action(type, label, attributes = '', classes = '') {
  return `<button type="button" class="button ${classes}" data-act="${type}" ${attributes}>${label}</button>`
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
      <span class="pin-status">${isOpen ? '营业网点' : id === 'hub' ? '待筹开' : '待建设'}</span>
    </button>`
  }).join('')
  return `<section class="map-card" aria-labelledby="network-title">
    <div class="card-head">
      <div><h2 id="network-title">云港网点地图</h2><p>选择网点查看经营和筹开安排</p></div>
      <span class="map-count"><b>${openCount}</b> / 3 家开业</span>
    </div>
    <div class="map-scene">
      <canvas id="network-map" width="1800" height="828" aria-hidden="true"></canvas>
      ${pins}
    </div>
    <div class="map-key">
      <span><i class="key-dot hub"></i>销售与交付</span>
      <span><i class="key-dot retail"></i>展厅与试驾</span>
      <span><i class="key-dot service"></i>维修与保养</span>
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
      <small>交付 ${team.delivery} · 工位 ${team.repair}</small>
    </button>`).join('')
  return `<section class="desk">
    <h2>筹开全功能店</h2>
    <div class="setup-step">
      <h3><span>1</span> 选择店址</h3>
      <div class="choices sites">${sites}</div>
    </div>
    <div class="setup-step">
      <h3><span>2</span> 安排首批班组</h3>
      <div class="choices teams">${teams}</div>
      <p class="subtle setup-info">首批资源含 2 台可售车，以及交付区、维修工位和常用备件。</p>
    </div>
    <div class="opening-total"><span>筹开支出</span><strong>${money(cost)}</strong></div>
    <div class="opening-total remaining"><span>开业后可用资金</span><b>${money(state.cash - cost)}</b></div>
    ${action('open', '挂牌营业 <span aria-hidden="true">↗</span>', '', 'primary full')}
  </section>`
}

function branchOffer(id) {
  const branch = BRANCHES[id]
  const { allowed, reasons } = expansion(state, id)
  const achievements = [
    ['首店挂牌营业', state.opened],
    ['结算满 3 个营业日', state.tick >= DAY_TICKS * 3],
    ['完成首台交付和首张维修单', state.totals.deliveries && state.totals.repairs],
  ]
  if (state.stores.retail || state.stores.service) {
    achievements.push(['完成一次跨店接收或备件调拨', state.totals.handoffs || state.totals.transfers])
  }
  achievements.push(['备足建设资金与三日运营金', !reasons.includes('备足建设资金与三日运营金')])
  return `<section class="desk">
    <h2>筹开${branch.type}</h2>
    <p class="desk-intro">${branch.name}。${branch.detail}</p>
    <ul class="checklist">${achievements.map(([label, done]) =>
      `<li class="${done ? 'checked' : ''}"><span aria-hidden="true">${done ? '✓' : '○'}</span>${label}<small>${done ? '已完成' : '待完成'}</small></li>`).join('')}</ul>
    <div class="opening-total"><span>筹开支出</span><strong>${money(branch.setup)}</strong></div>
    <div class="opening-total remaining"><span>每日固定支出</span><b>${money(branch.fixed)}</b></div>
    ${action('branch', '开设' + branch.type, 'data-shop="' + id + '"' + (allowed ? '' : ' disabled'), 'primary full')}
  </section>`
}

function groupJobs(jobs, empty) {
  if (!jobs.length) return '<p class="quiet">' + empty + '</p>'
  return '<div class="sheet-list">' + jobs.map((job) => `
    <button type="button" class="button sheet-item" data-inspect="job:${job.id}">
      <span><b>${job.customer}</b><small>${jobTitle(job)}</small></span><span>${jobStatus(state, job)}</span>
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

function jobSheet(job) {
  if (!job) return sheet('当前业务', '', '<p class="quiet">此业务已归档。可以在经营记录查看结果。</p>')
  const status = jobStatus(state, job)
  const leadOrTest = ['lead', 'test'].includes(job.stage)
  const planned = job.appointment !== undefined && job.completed === null ?
    '<p class="desk-intro">已安排从 ' + moment(job.appointment) + ' 起办理</p>' : ''
  const estimate = job.promise !== undefined && job.completed === null ?
    '<p class="desk-intro">约 ' + moment(job.promise) + ' 取车</p>' : ''
  const timing = jobTiming(job)
  const work = timing ? `<div class="work-progress">
    <p>预计 ${moment(timing.end)} 完成当前环节</p>
    ${progressMeter('当前办理进度', timing.start, timing.end)}
  </div>` : ''
  let choices = ''
  if (waitingForParts(state).includes(job)) {
    choices = `<div class="decision-options">${partOptions(state, job).map((option) =>
      action('part', `<span>${option.label}</span><small>${moment(state.tick + option.ticks)} · ${money(option.cost)}</small>`,
        'data-job="' + job.id + '" data-method="' + option.id + '"', 'decision-option')).join('')}</div>`
  } else if (job.eta !== null) {
    const route = state.events.find((event)=>event.visual?.job===job.id && event.visual.kind==='partsSent' && hasRoute(event))
    choices = '<p class="quiet">备件预计 ' + moment(job.eta) + ' 到店验收。</p>' +
      (route ? `<button type="button" class="button sheet-link" data-replay="${route.id}">查看调件路线 ↗</button>` : '')
  } else {
    const times = scheduleChoices(state, job)
    if (times.length) {
      choices = `<div class="decision-options">${times.map((at) =>
        action('schedule', (leadOrTest ? '安排试驾 ' : '安排交付 ') + moment(at),
          'data-job="' + job.id + '" data-at="' + at + '"')).join('')}</div>`
    }
  }
  if (job.preferredBay !== undefined && job.completed === null && job.until === null && job.part) {
    choices += '<p class="desk-intro">已分配至 ' + (job.preferredBay + 1) + ' 号工位</p>'
  }
  if (job.completed !== null) {
    const event = state.events.find((entry) => entry.visual?.job === job.id && replayable(entry))
    if (event) choices += `<button type="button" class="button sheet-link" data-replay="${event.id}">回放这笔业务 ▷</button>`
  }
  return sheet(job.customer, jobTitle(job) + ' · ' + status, planned + estimate + work + choices)
}

function milestones() {
  const steps = [
    [state.opened, '首店开业', '选址、组班与备货'],
    [state.reports.length >= 3, '稳定营业', '完成 3 个营业日结算'],
    [state.stores.retail || state.stores.service, '开第二家店', '扩大展厅覆盖或售后能力'],
    [state.stores.retail && state.stores.service, '三店协作', '连接试驾、交付与保养'],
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
    <div class="section-head"><h2>业务队列</h2><span>${labels[shop.id]} · ${jobs.length} 笔</span></div>
    ${jobs.length ? `<ul class="job-list">${jobs.slice(0, 9).map((job) => `<li>
      <div><b>${jobTitle(job)}</b><small>${job.customer}${job.benefit ? ' · ' + job.benefit : ''}</small></div>
      <div class="job-next"><span>${jobStatus(state, job)}</span>
        <small>${job.eta !== null ? moment(job.eta) + ' 到件' : job.promise !== undefined ? moment(job.promise) + ' 交车' : ''}</small></div>
    </li>`).join('')}</ul>` : '<p class="quiet">当前预约已处理。营业时间推进后会有新业务。</p>'}
  </section>`
}

function eventList(events) {
  if (!events.length) return '<p class="quiet">挂牌营业后，这里会记录交付、完工和调配进度。</p>'
  return '<ol class="event-list">' + events.map((event) => `
    <li class="event ${event.type}">
      <i aria-hidden="true"></i>
      <div><time>${moment(event.tick)} · ${labels[event.shop]}</time><b>${event.title}</b><p>${event.detail}</p>
      ${replayable(event) ? `<button type="button" class="text-button" data-replay="${event.id}">回放 ▷</button>` : ''}</div>
    </li>`).join('') + '</ol>'
}

function supplies(header = true) {
  const shop = state.stores[selectedShop]
  if (!shop) return ''
  const inTransit = state.shipments.filter(({ shop: destination }) => destination === shop.id)
  const rows = []
  if (shop.id === 'hub') {
    for (const [key, car] of Object.entries(VEHICLES)) {
      rows.push(`<li><span>${car.name}<small>可售车</small></span><b>${state.vehicles[key]} 台</b>
        ${action('stock', '订车', 'data-vehicle="' + key + '"', 'small')}</li>`)
    }
  }
  for (const [key, quantity] of Object.entries(shop.parts)) {
    rows.push(`<li><span>${PARTS[key].name}<small>在库可用</small></span><b>${quantity} 件</b></li>`)
  }
  const content = `${rows.length ? '<ul class="supply-list">' + rows.join('') + '</ul>' : '<p class="quiet">订单由首店匹配车源并安排交付。</p>'}
    ${inTransit.length ? '<ul class="transit-list">' + inTransit.map((item) =>
      '<li>' + (item.vehicle ? VEHICLES[item.vehicle].name : PARTS[item.part].name) + ' · ' + moment(item.eta) + ' 到店</li>').join('') + '</ul>' : ''}`
  return header ? `<section class="content-card"><div class="section-head"><h2>库存与在途</h2><span>${labels[shop.id]}</span></div>${content}</section>` : content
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
    ${policyToggle('replenish', '按订单补货', '进车和补件预留三日固定支出。')}
    ${policyToggle('transfer', '代办普通调拨', transferReady ?
      '有备件可调时，安排运输和验收，并与客户确认时段。' : '完成首次备件调拨及验收后可启用。', !transferReady)}`
}

function fieldDetails(model) {
  if (!inspected) return ''
  const { jobs } = model
  if (inspected.startsWith('job:')) {
    return jobSheet(state.jobs.find(({id})=>id===Number(inspected.split(':')[1])))
  }
  if (inspected === 'sales') {
    return sheet('展厅与试驾', '点客户查看试驾时段。',
      groupJobs(jobs.filter(({stage})=>['lead','test','contract','handoff'].includes(stage)), '展车可参观。下一位客户到店后会出现在这里。'))
  }
  if (inspected === 'delivery') {
    return sheet('交付区', '车源、付款及交付检查齐全后可交车。',
      groupJobs(jobs.filter(({stage})=>stage==='delivery'),'当前交付位空闲。') +
      action('upgrade', '增加交付位 · ' + money(20_000), 'data-shop="hub" data-resource="delivery"', 'sheet-link'))
  }
  if (inspected === 'parts') return sheet('配件库', '', supplies(false))
  if (inspected === 'staff') return sheet('员工授权', '', management())
  const bay = inspected.startsWith('bay:') ? Number(inspected.split(':')[1]) : null
  const repair = jobs.filter((job)=>job.stage==='intake'||(job.stage==='repair'&&job.until===null))
  if (bay === null) return sheet('接车区', '接车顾问核对工单和车主授权。', groupJobs(repair,'当前没有待接车辆。'))
  const repairChoices = repair.length ? '<div class="sheet-list">' + repair.slice(0,6).map((job)=>
    action('bay', `<span><b>${job.customer}</b><small>${jobTitle(job)}</small></span><span>排入工位</span>`,
      'data-job="' + job.id + '" data-bay="' + bay + '"', 'sheet-item')).join('') + '</div>' :
    '<p class="quiet">工位空闲。车辆接车并确认配件后可安排入位。</p>'
  const upgrade = selectedShop === 'hub' ? action('upgrade', '增设快保工位 · ' + money(24_000),
    'data-shop="hub" data-resource="repair"', 'sheet-link') : ''
  return sheet((bay+1) + ' 号维修工位', '选择一辆车分配给此工位。', repairChoices + upgrade)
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
    '离店期间 · 交付 ' + catchUp.deliveries + ' 台 · 完工 ' + catchUp.repairs + ' 单' :
    '已交付 ' + state.totals.deliveries + ' 台 · 已完工 ' + state.totals.repairs + ' 单'
  return `<div class="ribbon">
    <span>${current}</span>
    ${missing ? `<button type="button" class="button pending" data-pending>${missing} 辆待件</button>` : ''}
    ${last ? `<button type="button" class="button" data-replay="${last.id}">回看刚才 ▷</button>` : ''}
    <button type="button" class="button" data-inspect="staff">员工授权</button>
  </div>`
}

function overview(model) {
  const panel = model.open ? fieldDetails(model) : openShop()
  const title = model.open ? state.stores[selectedShop].name : '开起第一家店'
  const affordance = { hub: '点击车辆、工位或配件库', retail: '点击展车或顾客安排试驾', service: '点击接车区、维修工位或配件库' }
  const markers = model.targets.map(({key,label,name,status,x,y})=>`
    <button type="button" data-inspect="${key}" aria-label="${name}" aria-pressed="${inspected===key}"
      class="scene-spot ${status} ${label?'labelled':''}" style="--x:${x}%;--y:${y}%">
      ${label ? '<span>' + label + '</span>' : ''}
    </button>`).join('')
  return `<section class="stage-card ${panel?'has-sheet':''}" aria-labelledby="stage-name">
    <div class="shop-stage">
      <canvas id="shop-scene" width="${SCENE_WIDTH*2}" height="${SCENE_HEIGHT*2}" aria-hidden="true"></canvas>
      <div class="stage-title">
        <h1 id="stage-name">${title}</h1>
        <p>${model.open ? affordance[model.id] : '待筹开 · 选择店址和班组'}</p>
      </div>
      <div class="scene-spots">${markers}</div>
      <div class="motion-caption" data-playing hidden role="status"></div>
    </div>
    ${panel ? '<div class="stage-sheet">' + panel + '</div>' : ''}
    ${model.open ? '<div class="stage-footer">' + statusRibbon() + operatingClock() + '</div>' : ''}
  </section>
  ${model.open ? `<details class="floor-details"><summary>门店业务与库存</summary>
    <div class="lower-grid">${queue()}${supplies()}</div>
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
    '<p class="quiet">有跨店订单或备件调拨时，运输和交接会在地图上出现。</p>'
}

function network() {
  const branch = selectedShop !== 'hub' && !state.stores[selectedShop]
  return `<div class="network-header"><h1>区域地图</h1>${operatingClock()}</div>
    <div class="workspace">
      ${mapCard()}
      ${branch ? branchOffer(selectedShop) : `<section class="desk">
        <h2>跨店协作</h2>${activeRoutes()}
        ${!state.opened ? '<button type="button" class="button primary full" data-enter="hub">回首店筹开</button>' : ''}
      </section>`}
    </div>
    <div class="route-caption" data-playing hidden role="status"></div>
    ${milestones()}`
}

function records() {
  const reports = state.reports.map((report) => `<tr>
    <th scope="row">第 ${report.day} 日</th><td>${report.deliveries}</td><td>${report.repairs}</td>
    <td>${report.onTime} / ${report.rebooked} / ${report.late}</td>
    <td>${money(report.contribution - report.costs)}</td><td>${money(report.cash)}</td></tr>`).join('')
  return `<div class="title-row"><div><h1>经营记录</h1><p>查看每次完工、交车和网点交接。</p></div></div>
    <section class="content-card report-card">
      <div class="section-head"><h2>日终结算</h2><span>最近 21 个营业日</span></div>
      ${reports ? `<div class="table-wrap"><table>
        <thead><tr><th>营业日</th><th>交付</th><th>完工</th><th>准时 / 改约 / 超时</th><th>经营结余</th><th>期末资金</th></tr></thead>
        <tbody>${reports}</tbody></table></div>` : '<p class="quiet">营业时钟走到 17:00 后生成当天结算。</p>'}
    </section>
    <section class="content-card history-card"><div class="section-head"><h2>业务时间线</h2></div>${eventList(state.events)}</section>`
}

function guide() {
  const entries = [
    ['筹开与三种网点', '全功能店具备销售、交付和售后。零售中心承接展示、试驾与订单，新能源交付由首店接收。服务中心按人员、工位和设备承接保养及维修。',
      'https://www.dongfeng-nissan.com.cn/about/dealer-league/dealer-league', '东风日产专营店加盟说明'],
    ['谁能交付这台车', '销售确认订单后，交付人员核对车源、交付前检查、款项条件和凭证。一辆可售车一旦分配给订单，就从可用库存扣减，交付时才记销量。',
      'https://swt.xinjiang.gov.cn/xjswt/c114340/201908/85331898043b4322b07f383c4ba53ba4.shtml', '《汽车销售管理办法》'],
    ['为什么有工位也要等', '接车后需要确认项目、价格和客户授权。维修要同时有工位、技师和可用备件。配件到店验收入库后才可领用，完工后进行检查和结算。',
      'https://www.gov.cn/gongbao/2024/issue_11146/202402/content_6930538.html', '《机动车维修管理规定》'],
    ['保养权益随车辆而变', '全新轩逸家族与 N7 的保养权益需核对适用车型、保养节点及随车手册。试营业的轩逸二保工单示范如何把免保项目计入结算。',
      'https://www.dongfeng-nissan.com.cn/owner/commitment', '东风日产售后服务承诺'],
  ]
  return `<div class="title-row"><div><h1>业务手册</h1><p>遇到交接、缺件或免保时，可以回来查。</p></div></div>
  <div class="guide-grid">
    ${entries.map(([title, detail, url, source]) => `<article class="content-card guide-card">
      <h2>${title}</h2><p>${detail}</p><a href="${url}" target="_blank" rel="noopener noreferrer">${source} ↗</a></article>`).join('')}
    <article class="content-card guide-card"><h2>离店与回店</h2>
      <p>营业从 09:00 持续到 17:00。现实约 60 分钟过一个营业日，员工按时段逐步处理业务。关页后按实际离开时长补算，最多计算 8 个现实小时。</p>
      <p>暂停时营业时钟、在办业务和运输会一起停下。点击展厅、车辆或工位查看办理进度。「回看刚才」播放已办结业务的经过。</p>
      <p>此设备的这个浏览器保存门店进度。用不同浏览器或独立的浏览器配置，可以各自开店。</p>
    </article>
  </div>`
}

function play(events, replay = false) {
  if (events.length) clip = { events, start: performance.now(), replay, page, shop: selectedShop }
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
  element.textContent = frame ? (frame.replay ? '回放 · ' : '') + motionTitle(frame.event) : ''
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
    if (frame || moving) raf = requestAnimationFrame(draw)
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
  for (const meter of view.querySelectorAll('progress[data-start]')) {
    meter.value = displayedTick(credit) - Number(meter.dataset.start)
  }
}

function render() {
  stopDrawing?.()
  const focused = document.activeElement
  const keepFocus = focused instanceof HTMLButtonElement && view.contains(focused) ? { ...focused.dataset } : null
  const detailOpen = view.querySelector('.floor-details')?.open
  navigation.querySelectorAll('[data-page]').forEach((tab) => {
    if (tab.dataset.page === page) tab.setAttribute('aria-current', 'page')
    else tab.removeAttribute('aria-current')
  })
  clock.innerHTML = `<div><span>第 ${dayOf(state.tick)} 个营业日</span><b data-clock-time></b></div>
    <span class="clock-status ${state.paused ? 'paused' : ''}"><i></i>${state.opened ? state.paused ? '暂停' : '营业中' : '筹备中'}</span>
    <span class="cash" aria-label="可用资金 ${money(state.cash)}">${money(state.cash)}</span>`
  const model = page === 'overview' ? describeScene(state, selectedShop) : null
  view.innerHTML = model ? overview(model) : page === 'network' ? network() : page === 'records' ? records() : guide()
  updateClock()
  view.setAttribute('aria-busy', 'false')
  if (detailOpen && view.querySelector('.floor-details')) view.querySelector('.floor-details').open = true
  const film = clip?.page===page && clip?.shop===selectedShop ? clip : null
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  if (model) stopDrawing = mountScene(view.querySelector('#shop-scene'), model, film, frameLabel, reduced)
  else if (page === 'network') stopDrawing = mountMap(view.querySelector('#network-map'), film, reduced)
  if (reduced && film && clipFrame(film, performance.now())) {
    frameLabel({ event: film.events.at(-1), replay: film.replay })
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
  const here = fresh.filter(({shop})=>shop===selectedShop)
  const opening = here.find(({visual})=>visual.kind==='open')
  const expansion = here.find(({visual})=>visual.kind==='upgrade')
  if (opening || expansion) {
    play([opening ?? expansion])
    return
  }
  const focused = here.filter(({visual})=>lastTransfer!==undefined && visual.job===lastTransfer &&
    ['partsArrive','repairStart','repairDone'].includes(visual.kind)).reverse()
  if (focused.length) {
    play(focused.slice(0,2))
    if (focused.some(({visual})=>visual.kind==='repairDone')) lastTransfer = undefined
    return
  }
  const visible = here.filter(({visual})=>!['partsSent','handoff'].includes(visual.kind)).reverse()
  if (visible.length) play(visible.slice(0,2))
}

async function performRequest(nextAction) {
  try {
    const previous = state
    const result = await loadGame(nextAction)
    state = result.state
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
        lastTransfer = nextAction.job
        showMessage('备件已安排，顾问已更新进度')
      }
      if (nextAction.type === 'schedule') showMessage('已安排预约 ' + moment(nextAction.at))
      if (nextAction.type === 'bay') showMessage('已安排 ' + (nextAction.bay+1) + ' 号工位')
    }
    if (nextAction || previous?.revision !== state.revision || result.catchUp) {
      showNewBusiness(previous, result)
      render()
      if (nextAction?.type==='branch' && !result.error) window.scrollTo({ top: 0 })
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

document.addEventListener('click', (event) => {
  const button = event.target.closest('button')
  if (!button || !state) return
  const data = button.dataset
  if (data.page) {
    page = data.page
    if (page==='overview' && !state.stores[selectedShop]) selectedShop='hub'
    clip = null
    inspected = null
    render()
    window.scrollTo({ top: 0 })
    navigation.querySelector('[aria-current="page"]')?.focus({ preventScroll: true })
  } else if (data.pick || data.enter) {
    selectedShop = data.pick ?? data.enter
    inspected = null
    clip = null
    if (state.stores[selectedShop] || selectedShop==='hub') page='overview'
    render()
    if (page==='overview') window.scrollTo({ top: 0 })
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
      inspected='job:'+next.id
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
