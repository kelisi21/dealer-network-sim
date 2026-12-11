import { VEHICLE_OUTLINES } from './assets/vehicles/models/outlines.mjs?v=13'
import { projectAt } from './camera.mjs?v=10'

const project = (l,x,y,z) => projectAt(l.ox,l.oy,l.scale,x,y,z)

export function groundOutline(l,x,y,w,d,z) {
  return [[x,y],[x+w,y],[x+w,y+d],[x,y+d]].map(([u,v])=>project(l,u,v,z))
}

export function boxOutline(l,x,y,w,d,h,z) {
  const top = groundOutline(l,x,y,w,d,z+h)
  const base = groundOutline(l,x,y,w,d,z)
  return [top[0],top[1],base[1],base[2],base[3],top[3]]
}

const vehicleShapes = new Map()

export function vehicleHit(l,position,floor,vehicle,yaw) {
  const views = VEHICLE_OUTLINES[vehicle]
  const turn = Math.round(yaw*views.length/(2*Math.PI))
  const angle = (turn%views.length+views.length)%views.length
  const key = [vehicle,angle,l.scale].join(':')
  let geometry = vehicleShapes.get(key)
  if (!geometry) {
    const points = views[angle]
    const scale = l.scale/96
    const outline = []
    for (let i=0; i<points.length; i+=2) outline.push([points[i]*scale,points[i+1]*scale])
    geometry = hitGeometry([outline])
    vehicleShapes.set(key,geometry)
  }
  const [x,y] = project(l,...position,floor)
  return { ...geometry, x:geometry.x+x, y:geometry.y+y }
}

export function hitGeometry(outline) {
  const points = outline.flat()
  const padding = 4
  const x = Math.min(...points.map(p=>p[0]))-padding
  const y = Math.min(...points.map(p=>p[1]))-padding
  const w = Math.max(...points.map(p=>p[0]))-x+padding
  const h = Math.max(...points.map(p=>p[1]))-y+padding
  const path = outline.map(polygon => 'M'+polygon.map(([u,v])=>
    (u-x).toFixed(2)+','+(v-y).toFixed(2)).join('L')+'Z').join('')
  return { x,y,w,h,path }
}
