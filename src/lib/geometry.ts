export function imagePlacement(transform: number[], W: number, H: number, it: { x: number; y: number; w: number; h: number; rot: number }) {
  const [a, b, c, d, e, f] = transform, det = a * d - b * c
  const vx = (it.x + it.w / 2) * W - e, vy = (it.y + it.h / 2) * H - f
  const cx = (d * vx - c * vy) / det, cy = (-b * vx + a * vy) / det
  const angle = (it.rot * Math.PI) / 180
  const ux = (d * Math.cos(angle) - c * Math.sin(angle)) / det
  const uy = (-b * Math.cos(angle) + a * Math.sin(angle)) / det
  const scale = Math.hypot(ux, uy), width = it.w * W * scale, height = it.h * H * scale
  const theta = Math.atan2(uy, ux), cos = Math.cos(theta), sin = Math.sin(theta)
  return {
    x: cx - (width / 2) * cos + (height / 2) * sin,
    y: cy - (width / 2) * sin - (height / 2) * cos,
    width, height, angle: (theta * 180) / Math.PI,
  }
}
