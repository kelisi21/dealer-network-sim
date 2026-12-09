import {
  BRANCHES, DAY_TICKS, PARTS, SITES, TEAMS, VEHICLES,
  dayOf, expansion, fixedCost, jobStatus, jobTitle, moment, openingCost, partOptions, timeOf, waitingForParts,
} from './game.mjs'
import { loadGame } from './storage.mjs'
import { drawMap } from './map.mjs'

const view = document.querySelector('#view')
const clock = document.querySelector('#clock')
const message = document.querySelector('#message')
const navigation = document.querySelector('.navigation')
const currency = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', maximumFractionDigits: 0 })
const money = (amount) => currency.format(amount)
const labels = { hub: '全功能店', retail: '零售中心', service: '服务中心' }
const axes = { hub: '33% 42%', retail: '74% 34%', service: '62% 72%' }
const selection = { site: 'avenue', team: 'balanced' }
let state
let page = 'overview'
let selectedShop = 'hub'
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

function pendingCards() {
  const jobs = waitingForParts(state)
  if (!jobs.length) return '<p class="quiet">当前排程由员工处理。缺件、调拨等事项会在这里出现。</p>'
  return '<div class="decision-list">' + jobs.slice(0, 3).map((job) => {
    const options = partOptions(state, job).map((option) => {
      const eta = state.tick + option.ticks
      return action('part', `<span>${option.label}</span><small>${moment(eta)} 到店 · ${money(option.cost)}</small>`,
        'data-job="' + job.id + '" data-method="' + option.id + '"', 'decision-option')
    }).join('')
    return `<article class="decision">
      <h3>${job.customer} · ${PARTS[job.part].name}</h3>
      <p>${state.stores[job.shop].name} · 约 ${moment(job.promise)} 取车</p>
      <div class="decision-options">${options}</div>
    </article>`
  }).join('') + '</div>'
}

function dailyDesk() {
  const shop = state.stores[selectedShop]
  const { capacity } = shop
  const inWork = state.jobs.filter((job) => job.shop === shop.id && job.until !== null).length
  const openJobs = state.jobs.filter((job) => job.shop === shop.id && job.completed === null).length
  const rows = shop.id === 'retail'
    ? [['试驾顾问', capacity.sales], ['已交接订单', shop.handoffs], ['待办业务', openJobs]]
    : [['交付位', capacity.delivery ?? 0], ['维修工位', capacity.repair], ['办理中', inWork]]
  return `<section class="desk operating-desk">
    <div class="desk-top"><div><h2>${labels[shop.id]}营业台</h2><p class="subtle">${shop.name}</p></div>
      <span class="live-status ${state.paused ? 'paused' : ''}"><i></i>${state.paused ? '已暂停' : '营业中'}</span></div>
    <dl class="resource-strip">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
    <div class="decision-head"><h3>待你决定</h3><span>${waitingForParts(state).length} 项</span></div>
    ${pendingCards()}
    <div class="desk-controls">
      ${action('pause', state.paused ? '继续营业' : '暂停营业', '', 'secondary')}
      ${action('advance', '试玩推进一日 <span aria-hidden="true">⟶</span>', '', 'primary')}
    </div>
  </section>`
}

function stats() {
  const metrics = [
    ['待办业务', state.jobs.filter((job) => job.completed === null).length, '预约、订单与在修车辆', 'active'],
    ['已交付车辆', state.totals.deliveries, '已到账并完成交车', ''],
    ['已完工工单', state.totals.repairs, '保养、机修与完工检查', ''],
    ['跨店协作', state.totals.handoffs + state.totals.transfers, '订单接收与配件验收', ''],
  ]
  return '<div class="stat-strip">' + metrics.map(([label, value, detail, type]) => `
    <section class="stat ${type}"><h3>${label}</h3><b>${value}</b><span>${detail}</span></section>`).join('') + '</div>'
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
      <div><time>${moment(event.tick)} · ${labels[event.shop]}</time><b>${event.title}</b><p>${event.detail}</p></div>
    </li>`).join('') + '</ol>'
}

function supplies() {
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
  return `<section class="content-card">
    <div class="section-head"><h2>库存与在途</h2><span>${labels[shop.id]}</span></div>
    ${rows.length ? '<ul class="supply-list">' + rows.join('') + '</ul>' : '<p class="quiet">订单由首店匹配车源并安排交付。</p>'}
    ${inTransit.length ? '<ul class="transit-list">' + inTransit.map((item) =>
      '<li>' + (item.vehicle ? VEHICLES[item.vehicle].name : PARTS[item.part].name) + ' · ' + moment(item.eta) + ' 到店</li>').join('') + '</ul>' : ''}
  </section>`
}

function policyToggle(key, title, detail, disabled = false) {
  return `<button type="button" class="policy-toggle" data-act="policy" data-policy="${key}" aria-pressed="${state.policies[key]}" ${disabled ? 'disabled' : ''}>
    <span><b>${title}</b><small>${detail}</small></span>
    <span class="switch" aria-hidden="true"></span>
  </button>`
}

function management() {
  const transferReady = state.totals.transfers > 0
  return `<section class="content-card">
    <div class="section-head"><h2>员工授权</h2><span>每日固定支出 ${money(fixedCost(state))}</span></div>
    ${policyToggle('replenish', '按订单补货', '进车和补件预留三日固定支出。')}
    ${policyToggle('transfer', '代办普通调拨', transferReady ?
      '有备件可调时，安排运输和验收，并与客户确认时段。' : '完成首次备件调拨及验收后可启用。', !transferReady)}
    ${selectedShop === 'hub' ? `<div class="upgrade-actions">
      ${action('upgrade', '增设快保工位 · ' + money(24_000), 'data-shop="hub" data-resource="repair"', 'secondary')}
      ${action('upgrade', '增设交付班次 · ' + money(20_000), 'data-shop="hub" data-resource="delivery"', 'secondary')}
    </div>` : ''}
  </section>`
}

function overview() {
  const desk = selectedShop !== 'hub' && !state.stores[selectedShop] ? branchOffer(selectedShop) :
    state.opened ? dailyDesk() : openShop()
  return `<div class="title-row">
    <div><h1>${state.opened ? '营业总览' : '开起第一家店'}</h1>
      <p>${state.opened ? '员工按预约、车型权益和备件状态推进业务。' : '选择店址和班组，配齐交付与售后资源。'}</p></div>
    <div class="title-balance"><span>当前可用资金</span><strong>${money(state.cash)}</strong></div>
  </div>
  ${catchUp ? `<div class="offline-note"><span>离店期间补算 ${new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 }).format(catchUp.ticks / DAY_TICKS)} 个营业日 · 交付 ${catchUp.deliveries} 台 · 完工 ${catchUp.repairs} 单</span><button type="button" data-dismiss>收起</button></div>` : ''}
  <div class="workspace">${mapCard()}${desk}</div>
  ${state.opened ? stats() : ''}
  ${milestones()}
  ${state.opened ? `<div class="lower-grid">${queue()}${supplies()}${management()}
    <section class="content-card"><div class="section-head"><h2>最近进度</h2><button type="button" class="text-button" data-page="records">查看记录 ↗</button></div>${eventList(state.events.slice(0, 5))}</section>
  </div>` : ''}`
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
        <tbody>${reports}</tbody></table></div>` : '<p class="quiet">营业日结束后生成结算。可在营业台选择「试玩推进一日」。</p>'}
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
      <p>现实 1 小时推进 1 个模拟营业日。单次离线最多补算 8 小时，暂停时保留订单、库存和预约。「试玩推进一日」使用同样的经营规则。</p>
      <p>此设备的这个浏览器保存门店进度。用不同浏览器或独立的浏览器配置，可以各自开店。</p>
    </article>
  </div>`
}

function render() {
  const focused = document.activeElement
  const keepFocus = focused instanceof HTMLButtonElement && view.contains(focused) ? { ...focused.dataset } : null
  navigation.querySelectorAll('[data-page]').forEach((tab) => {
    if (tab.dataset.page === page) tab.setAttribute('aria-current', 'page')
    else tab.removeAttribute('aria-current')
  })
  clock.innerHTML = `<div><span>第 ${dayOf(state.tick)} 个营业日</span><b>${timeOf(state.tick)}</b></div>
    <span class="clock-status ${state.paused ? 'paused' : ''}"><i></i>${state.opened ? state.paused ? '暂停' : '营业中' : '筹备中'}</span>`
  view.innerHTML = page === 'records' ? records() : page === 'guide' ? guide() : overview()
  view.setAttribute('aria-busy', 'false')
  const canvas = document.querySelector('#network-map')
  if (canvas) drawMap(canvas, state, selectedShop)
  if (keepFocus) {
    const target = [...view.querySelectorAll('button')].find((button) =>
      Object.keys(keepFocus).length > 0 && Object.entries(keepFocus).every(([key, value]) => button.dataset[key] === value))
    target?.focus({ preventScroll: true })
  }
}

async function performRequest(nextAction) {
  try {
    const previous = state?.revision
    const result = await loadGame(nextAction)
    state = result.state
    if (result.catchUp) catchUp = result.catchUp
    if (result.error) showMessage(result.error)
    if (nextAction?.type === 'branch' && !result.error) showMessage(labels[nextAction.shop] + '已开业')
    if (nextAction?.type === 'part' && !result.error) showMessage('备件已安排，顾问已更新进度')
    if (nextAction || previous !== state.revision || result.catchUp) render()
  } catch {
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

document.addEventListener('click', (event) => {
  const button = event.target.closest('button')
  if (!button || !state) return
  const data = button.dataset
  if (data.page) {
    page = data.page
    render()
    window.scrollTo({ top: 0 })
    navigation.querySelector('[aria-current="page"]')?.focus({ preventScroll: true })
  } else if (data.pick) {
    selectedShop = data.pick
    render()
  } else if (data.setting) {
    selection[data.setting] = data.value
    render()
  } else if (data.dismiss !== undefined) {
    catchUp = null
    render()
  } else if (data.act) {
    synchronize({ ...data, ...selection, type: data.act, job: Number(data.job) })
  }
})

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') synchronize()
})
window.addEventListener('pageshow', (event) => { if (event.persisted) synchronize() })
setInterval(() => { if (document.visibilityState === 'visible') synchronize() }, 12_000)
synchronize()
