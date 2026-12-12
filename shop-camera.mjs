import { SCENE_WIDTH, SCENE_HEIGHT } from './shop-layout.mjs?v=13'

const MIN_ZOOM = .65
const MAX_ZOOM = 3
const initialView = () => ({ zoom:1, x:SCENE_WIDTH/2, y:SCENE_HEIGHT/2 })
const clamp = (value, min, max) => Math.min(max,Math.max(min,value))

export function shopCamera(view) {
  const positions = new Map()
  const pointers = new Map()
  let camera, world, position, shop, bounds, fit, dragging = false, suppressClick = false
  let zoomTimer

  function paint() {
    const { width, height } = bounds
    const scale = fit*position.zoom
    const padX = SCENE_WIDTH*.13, padY = SCENE_HEIGHT*.15
    const edgeX = Math.min(width/(2*scale),SCENE_WIDTH/2)
    const edgeY = Math.min(height/(2*scale),SCENE_HEIGHT/2)
    position.x = clamp(position.x,edgeX-padX,SCENE_WIDTH-edgeX+padX)
    position.y = clamp(position.y,edgeY-padY,SCENE_HEIGHT-edgeY+padY)
    world.style.transform = 'translate('+(width/2-position.x*scale)+'px,'+(height/2-position.y*scale)+'px) scale('+position.zoom+')'
  }

  function measure() {
    if (!camera) return
    const { clientWidth:width, clientHeight:height } = camera
    if (!width || !height) return
    bounds = { width,height }
    fit = Math.min(width/SCENE_WIDTH,height/SCENE_HEIGHT)
    world.style.width = SCENE_WIDTH*fit+'px'
    paint()
  }

  function changeAt(x,y,zoom,dx = 0,dy = 0) {
    const { left,top } = camera.getBoundingClientRect()
    const next = clamp(zoom,MIN_ZOOM,MAX_ZOOM)
    const oldScale = fit*position.zoom
    const newScale = fit*next
    position.x += (x-left-bounds.width/2)*(1/oldScale-1/newScale)-dx/newScale
    position.y += (y-top-bounds.height/2)*(1/oldScale-1/newScale)-dy/newScale
    const zoomChanged = next !== position.zoom
    position.zoom = next
    paint()
    if (zoomChanged) refreshResolution()
  }

  function refreshResolution() {
    clearTimeout(zoomTimer)
    zoomTimer = setTimeout(() => world?.dispatchEvent(new Event('scenezoom')),90)
  }

  function centerOn(target, force = false) {
    const visible = camera.getBoundingClientRect()
    const rect = target.getBoundingClientRect()
    if (!force && rect.left >= visible.left && rect.right <= visible.right &&
        rect.top >= visible.top && rect.bottom <= visible.bottom) return
    const scale = fit*position.zoom
    position.x += (rect.left+rect.width/2-visible.left-visible.width/2)/scale
    position.y += (rect.top+rect.height/2-visible.top-visible.height/2)/scale
    paint()
  }

  const observer = new ResizeObserver(measure)
  const eventInCamera = (event) => bounds && camera?.tabIndex >= 0 && camera.contains(event.target)

  function resetCamera() {
    Object.assign(position,initialView())
    paint()
    refreshResolution()
  }

  view.addEventListener('dblclick',event=>{
    if (!eventInCamera(event) || event.target.closest('.scene-spot') || dragging || suppressClick) return
    resetCamera()
  })

  view.addEventListener('wheel', event => {
    if (!eventInCamera(event) || event.ctrlKey || event.metaKey || !event.deltaY) return
    event.preventDefault()
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bounds.height : 1
    changeAt(event.clientX,event.clientY,position.zoom*Math.exp(-event.deltaY*units*.0016))
  },{ passive:false })

  document.addEventListener('pointerdown', event => {
    if (pointers.size === 0) suppressClick = false
    if (!eventInCamera(event) || (event.button !== 0 && event.button !== 1) ||
        (pointers.size && (event.pointerType !== 'touch' || pointers.size >= 2))) return
    if (event.button === 1) event.preventDefault()
    const point = [event.clientX,event.clientY]
    pointers.set(event.pointerId,{ start:point, point })
    if (dragging) view.setPointerCapture(event.pointerId)
  })

  document.addEventListener('pointermove', event => {
    const pointer = pointers.get(event.pointerId)
    if (!pointer || !camera || !bounds) return
    const old = pointer.point
    const next = [event.clientX,event.clientY]
    const other = [...pointers.values()].find(p => p !== pointer)?.point
    if (!dragging && !other && Math.hypot(next[0]-pointer.start[0],next[1]-pointer.start[1]) < 5) return
    if (!dragging) {
      dragging = suppressClick = true
      for (const id of pointers.keys()) view.setPointerCapture(id)
      camera.classList.add('dragging')
    }
    pointer.point = next
    if (other) {
      const before = Math.hypot(old[0]-other[0],old[1]-other[1])
      const after = Math.hypot(next[0]-other[0],next[1]-other[1])
      changeAt((old[0]+other[0])/2,(old[1]+other[1])/2,position.zoom*after/Math.max(1,before),
        (next[0]-old[0])/2,(next[1]-old[1])/2)
    } else {
      changeAt(old[0],old[1],position.zoom,next[0]-old[0],next[1]-old[1])
    }
  })

  function release(event) {
    if (!pointers.delete(event.pointerId) || pointers.size) return
    dragging = false
    camera?.classList.remove('dragging')
  }
  document.addEventListener('pointerup',release)
  document.addEventListener('pointercancel',release)
  view.addEventListener('lostpointercapture',event => {
    if (event.target === view) release(event)
  })
  view.addEventListener('click',event => {
    if (suppressClick && event.detail > 0) {
      event.preventDefault()
      event.stopPropagation()
    }
  },true)

  view.addEventListener('focusin', event => {
    if (eventInCamera(event) && event.target.matches('.scene-spot:focus-visible')) centerOn(event.target)
  })
  view.addEventListener('keydown', event => {
    if (event.target !== camera || event.ctrlKey || event.metaKey || !bounds) return
    const offsets = { ArrowLeft:[64,0], ArrowRight:[-64,0], ArrowUp:[0,64], ArrowDown:[0,-64] }
    const offset = offsets[event.key]
    if (offset) changeAt(0,0,position.zoom,...offset)
    else if (['+','=','-','0','Home'].includes(event.key)) {
      if (event.key === '0' || event.key === 'Home') {
        resetCamera()
      } else {
        const { left,top } = camera.getBoundingClientRect()
        changeAt(left+bounds.width/2,top+bounds.height/2,position.zoom*(event.key==='-' ? 1/1.2 : 1.2))
      }
    } else return
    event.preventDefault()
  })

  return (element,destination) => {
    observer.disconnect()
    clearTimeout(zoomTimer)
    if (shop !== element?.dataset.shop) {
      pointers.clear()
      dragging = false
    }
    camera = element
    bounds = undefined
    if (!camera) { shop = undefined; return }
    shop = camera.dataset.shop
    position = positions.get(shop) ?? initialView()
    positions.set(shop,position)
    world = camera.firstElementChild
    camera.classList.toggle('dragging',dragging)
    measure()
    if (destination && bounds) centerOn(destination,position.zoom > 1)
    observer.observe(camera)
  }
}
