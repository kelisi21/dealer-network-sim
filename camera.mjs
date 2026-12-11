// The shop and the city map share the same angle. Only their map scales differ.
export const GROUND_SLOPE = 10.8 / 26

export function projectAt(ox, oy, scale, x, y, z = 0) {
  return [ox + (x - y) * scale, oy + (x + y) * scale * GROUND_SLOPE - z]
}
