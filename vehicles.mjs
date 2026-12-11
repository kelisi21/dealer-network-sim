export const VEHICLES = {
  n7: { name: 'N7', power: '纯电', shape: '轿车', cost: 89_000, price: 111_000, color: '#7e9987', length: 1.23, width: .61, roof: 34 },
  n6: { name: 'N6', power: '插电混动', shape: '轿车', cost: 84_000, price: 104_000, color: '#b3a9b0', length: 1.18, width: .59, roof: 34 },
  nx7: { name: 'NX7', power: '新能源', shape: 'SUV', cost: 103_000, price: 130_000, color: '#7b8948', length: 1.21, width: .64, roof: 42 },
  nx8: { name: 'NX8', power: '新能源', shape: 'SUV', cost: 115_000, price: 145_000, color: '#686498', length: 1.24, width: .65, roof: 44 },
  sylphy: { name: '轩逸家族', power: '燃油', shape: '轿车', cost: 68_000, price: 86_000, color: '#bca68e', length: 1.13, width: .56, roof: 34 },
  teana: { name: '天籁·鸿蒙座舱', power: '燃油', shape: '轿车', cost: 108_000, price: 135_000, color: '#606b7c', length: 1.24, width: .6, roof: 34 },
}

export const MODELS = Object.keys(VEHICLES)
export const NEW_ENERGY_MODELS = MODELS.filter((id) => VEHICLES[id].power !== '燃油')

export function vehicleImage(id) {
  return './assets/vehicles/' + id + '.webp'
}
