// Ignore unused section min-height space when measuring the repeating footer band.
export function footerBand(padding: number, trailing: { bottom: number; marginBottom: number }[]) {
  return padding + Math.max(0, ...trailing.map((el) => el.bottom + el.marginBottom))
}

// Split the body into page-sized slices at paragraph or table-row boundaries.
// Header and footer bands are repeated per page by the caller.
export function paginate(blocks: { top: number; bottom: number }[], total: number, pageH: number, padT: number, padB: number) {
  const contentH = pageH - padT - padB, cuts: [number, number][] = []
  if (!Number.isFinite(contentH) || contentH <= 0) throw new Error('Хуудасны захын хэмжээ буруу байна')
  let start = 0, limit = pageH - padB, used = false
  for (const b of blocks) {
    if (b.bottom > limit && used) {
      cuts.push([start, b.top])
      start = b.top
      limit = start + contentH
    }
    // a block taller than a page has to be cut through
    while (b.bottom > limit) {
      cuts.push([start, limit])
      start = limit
      limit += contentH
    }
    used = true
  }
  if (total > start + 1 || !cuts.length) cuts.push([start, total])
  return cuts
}
