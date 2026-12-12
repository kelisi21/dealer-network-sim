const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const url = process.argv[2] || 'http://127.0.0.1:8893/'

async function saved(page) {
  return page.evaluate(() => new Promise((resolve,reject) => {
    const open = indexedDB.open('my-dealership',1)
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const read = db.transaction('progress').objectStore('progress').get('game')
      read.onsuccess = () => { db.close(); resolve(read.result) }
      read.onerror = () => reject(read.error)
    }
  }))
}

async function visit(browser, options, test) {
  const context = await browser.newContext({ locale:'zh-CN',reducedMotion:'reduce',...options })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{if (r.status()>=400) errors.push(r.status()+' '+r.url())})
  page.setDefaultTimeout(12000)
  try {
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:35000})
    await page.locator('[data-act="open"]').click()
    await page.locator('.stage-sheet.opened').waitFor()
    await test(page)
    assert.deepEqual(errors,[])
  } finally {
    await context.close()
  }
}

async function leave(page, minutes) {
  await page.evaluate(minutes => {
    const clock = Date.now
    Date.now = () => clock()+minutes*60000
    document.dispatchEvent(new Event('visibilitychange'))
  },minutes)
}

async function tutorialAndBudget(page) {
  const panel = page.locator('.stage-sheet')
  const locate = page.locator('[data-tutorial="locate"]')
  await locate.click()
  await page.locator('[data-act="guide"]').click()
  await page.getByRole('heading',{name:'亲手安排维修台'}).waitFor()
  await locate.click()
  await page.locator('[data-act="bay"]').first().click()
  await page.getByRole('heading',{name:'确认零件库存'}).waitFor()
  await locate.click()
  await page.locator('[data-tutorial="next"]').click()
  assert.equal((await saved(page)).badges.welcome,0)
  const stage = page.locator('.shop-stage')
  const title = page.locator('.stage-title')
  assert.deepEqual(await stage.boundingBox(),await page.locator('.shop-camera').boundingBox())
  assert.deepEqual(await title.evaluate(el=>[getComputedStyle(el).backgroundColor,getComputedStyle(el).pointerEvents]),
    ['rgba(0, 0, 0, 0)','none'])
  const camera = page.locator('.shop-camera')
  const world = page.locator('.shop-world')
  const before = await world.boundingBox()
  const b = await camera.boundingBox()
  await page.mouse.move(b.x+60,b.y+40)
  await page.mouse.wheel(0,-260)
  await page.waitForFunction(w=>document.querySelector('.shop-world').getBoundingClientRect().width>w,before.width*1.2)
  await page.mouse.dblclick(b.x+25,b.y+20)
  await page.waitForFunction(w=>Math.abs(document.querySelector('.shop-world').getBoundingClientRect().width-w)<1,before.width)
  const firstWorker = page.locator('[data-worker="sales"]').first()
  await firstWorker.waitFor({state:'visible'})
  for (const delta of [-185,120,-170,235]) {
    const width = await page.locator('#shop-scene').evaluate(canvas=>canvas.width)
    await page.mouse.wheel(0,delta)
    await page.waitForFunction(previous=>document.querySelector('#shop-scene').width!==previous,width)
    assert.equal(await page.locator('[data-worker][hidden]').count(),0)
  }
  await camera.press('0')
  const path = firstWorker.locator('path')
  await path.hover()
  assert.match(await page.locator('.spot-tooltip').innerText(),/销售顾问/)
  await path.click()
  await panel.getByText('销售顾问',{exact:true}).waitFor()
  await panel.locator('.close-sheet').click()
  await firstWorker.focus()
  await firstWorker.press('Enter')
  await panel.getByText('销售顾问',{exact:true}).waitFor()
  await panel.locator('.close-sheet').click()
  const bounds = await panel.boundingBox()
  await panel.locator('[data-inspect="garage"]').click()
  assert.deepEqual(await panel.boundingBox(),bounds)
  assert.equal(await page.locator('.scene-spot[aria-pressed="true"]').count(),1)
  assert.equal(await panel.locator('[data-vehicle="n7"]').isDisabled(),true)
  assert.match(await panel.innerText(),/还差.*2,020/)
  await panel.locator('[data-vehicle="n6"]').click()
  assert.match(await panel.innerText(),/7,180/)
  assert.equal((await saved(page)).cash,91180)
  await panel.getByRole('button',{name:'取消进车'}).click()
  assert.equal((await saved(page)).cash,91180)
  await panel.locator('[data-vehicle="n6"]').click()
  await panel.locator('[data-act="confirm-stock"]').click()
  await panel.getByText(/已订购，预计/).waitFor()
  assert.equal((await saved(page)).cash,7180)
  await page.locator('[data-page="appointments"]').click()
  await page.locator('[data-edit-appointment="1"]').click()
  assert.match(await page.locator('.appointment-choices').innerText(),/11:30 提车/)
  await page.locator('[data-at="3"]').click()
  await page.getByText('已改约',{exact:true}).waitFor()
  await page.locator('[data-appointment-job="1"] .appointment-link').first().click()
  assert.ok(await page.locator('[data-located]').count())
  assert.doesNotMatch(await panel.innerText(),/进一台花|进车成本|打开预约表/)
  await panel.locator('[data-back]').click()
  assert.equal(await page.locator('h1').innerText(),'预约表')
  await page.locator('[data-page="overview"]').click()
  await page.locator('.floor-details summary').click()
  await page.locator('.job-list [data-focus-job]').first().click()
  await panel.locator('[data-back]').click()
  assert.ok(await page.locator('.floor-details').evaluate(el=>el.open))
  await page.locator('[data-sound]').click()
  await page.reload()
  await page.locator('[data-sound][aria-pressed="true"]').waitFor()
  assert.equal((await saved(page)).cash,7180)
  await page.locator('[data-sound]').click()
}

async function returnsAndShipping(page) {
  await page.locator('[data-tutorial="skip"]').click()
  const start = await saved(page)
  await leave(page,180)
  const panel = page.locator('.stage-sheet')
  await page.locator('.return-panel').waitFor()
  const end = await saved(page)
  const summary = await panel.innerText()
  assert.equal(end.tick,48)
  assert.ok(summary.includes(end.totals.revenue.toLocaleString('zh-CN')))
  assert.ok(summary.includes((start.cash + end.totals.revenue - end.cash).toLocaleString('zh-CN')))
  assert.doesNotMatch(summary,/利润/)
  await page.locator('[data-summary="dismiss"]').click()
  await page.locator('[data-summary="open"]').click()
  await page.locator('.return-panel [data-inspect="tasks"]').click()
  await panel.locator('[data-back]').click()
  await page.locator('.return-panel').waitFor()
  await page.locator('[data-page="network"]').click()
  await page.locator('[data-pick="service"]').click()
  await page.locator('[data-act="branch"]').click()
  await page.locator('[data-shop-switch]').waitFor()
  await leave(page,3.75)
  await page.locator('[data-pending]').click()
  assert.match(await panel.locator('[data-method="normal"]').innerText(),/13:30/)
  assert.match(await panel.locator('[data-method="supplier"]').innerText(),/15:00/)
  assert.match(await panel.locator('[data-method="express"]').innerText(),/可按原约定 12:00/)
  const cash = (await saved(page)).cash
  await panel.locator('[data-method="express"]').click()
  await panel.getByRole('heading',{name:'零件库 · 零件在路上'}).waitFor()
  assert.equal((await saved(page)).cash,cash-80)
  await page.selectOption('[data-shop-switch]','hub')
  await page.getByRole('heading',{name:'城东汽车商圈全功能店'}).waitFor()
  await page.locator('nav [data-page="records"]').click()
  assert.match(await page.locator('.history-card').innerText(),/−¥80/)
}

async function mobile(page) {
  await page.locator('[data-tutorial="skip"]').click()
  await page.evaluate(()=>scrollTo(0,0))
  const toggle = page.locator('[data-collapse]')
  const bar = await page.locator('.panel-bar').boundingBox()
  assert.ok(bar.y+bar.height<page.viewportSize().height)
  await toggle.tap()
  assert.ok(!await page.locator('.stage-sheet .desk').isVisible())
  await page.locator('.task-open').tap()
  assert.ok(await page.locator('.stage-sheet .desk').isVisible())
  await page.locator('[data-page="appointments"]').tap()
  await page.locator('[data-edit-appointment="1"]').tap()
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth))
  await page.locator('[data-location="showroom"] .appointment-link').first().tap()
  await page.locator('[data-located]').waitFor()
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth))
  await leave(page,48)
  await page.locator('.return-panel').waitFor()
  assert.match(await page.locator('.return-panel').innerText(),/离开 48 分钟/)
}

;(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true})
  try {
    await visit(browser,{viewport:{width:1366,height:768}},tutorialAndBudget)
    console.log('PASS tutorial, camera, worker, cash, booking, return, preferences')
    await visit(browser,{viewport:{width:1440,height:900}},returnsAndShipping)
    console.log('PASS catch-up, service opening, transfer, switching, records')
    for (const [width,height] of [[320,720],[390,844]]) {
      await visit(browser,{viewport:{width,height},isMobile:true,hasTouch:true},mobile)
      console.log('PASS mobile',width,height)
    }
  } finally { await browser.close() }
})().catch(e=>{ console.error(e);process.exitCode=1 })
