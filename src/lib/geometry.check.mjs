import assert from 'node:assert/strict'
import { imagePlacement } from './geometry.ts'

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`)
for (const transform of [
  [1, 0, 0, -1, -20, 830],
  [0, 1, 1, 0, -30, -20],
  [-1, 0, 0, 1, 620, -30],
  [0, -1, -1, 0, 830, 620],
  [2, 0, 0, -2, -40, 1660],
]) {
  for (const rot of [0, 15, 90, 180, 270]) {
    const p = imagePlacement(transform, 600, 800, { x: 0.2, y: 0.3, w: 0.25, h: 0.1, rot })
    const t = p.angle * Math.PI / 180
    const x = p.x + p.width / 2 * Math.cos(t) - p.height / 2 * Math.sin(t)
    const y = p.y + p.width / 2 * Math.sin(t) + p.height / 2 * Math.cos(t)
    const [a, b, c, d, e, f] = transform
    close(a * x + c * y + e, 0.325 * 600)
    close(b * x + d * y + f, 0.35 * 800)
    const r = rot * Math.PI / 180
    close((a * Math.cos(t) + c * Math.sin(t)) * p.width, Math.cos(r) * 0.25 * 600)
    close((b * Math.cos(t) + d * Math.sin(t)) * p.width, Math.sin(r) * 0.25 * 600)
  }
}
console.log('geometry ok')
