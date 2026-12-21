// node src/lib/paginate.check.mjs
import assert from 'node:assert'
import { footerBand, paginate } from './paginate.ts'

// Short sections have unused min-height space. It must not become a footer.
const shortFooter = footerBand(96, [])
assert.equal(shortFooter, 96)
assert.equal(footerBand(96, [{ bottom: 48, marginBottom: -48 }]), 96)
assert.equal(footerBand(96, [{ bottom: 80, marginBottom: -48 }]), 128)
for (const body of [132, 148]) {
  assert.deepEqual(paginate([{ top: 96, bottom: 114 }, { top: 114, bottom: body }], body, 1122.53, 96, shortFooter), [[0, body]])
}

// page 100 tall with 10px margins: content bottom is 90 on page 1, 80px of content per page after
assert.deepEqual(paginate([{ top: 10, bottom: 50 }], 100, 100, 10, 10), [[0, 100]])
assert.deepEqual(paginate([{ top: 10, bottom: 50 }, { top: 50, bottom: 95 }, { top: 95, bottom: 140 }], 150, 100, 10, 10), [[0, 50], [50, 95], [95, 150]])
assert.deepEqual(paginate([{ top: 10, bottom: 250 }], 260, 100, 10, 10), [[0, 90], [90, 170], [170, 260]])
// a last line shorter than the bottom margin is still kept
assert.deepEqual(paginate([{ top: 10, bottom: 85 }, { top: 85, bottom: 95 }], 95, 100, 10, 10), [[0, 85], [85, 95]])
console.log('paginate ok')
