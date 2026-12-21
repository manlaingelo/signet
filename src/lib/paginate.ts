// docx-preview only breaks pages at explicit breaks, so a section is one tall strip. Split it into
// page-sized [start, end) slices, breaking before a paragraph or table row rather than through one.
// ponytail: headers/footers are drawn once, where docx-preview put them; repeat them per page if it matters.
export function paginate(blocks: { top: number; bottom: number }[], total: number, pageH: number, padT: number, padB: number) {
  const contentH = pageH - padT - padB, cuts: [number, number][] = []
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
  if (total - start > padB + 1 || !cuts.length) cuts.push([start, total])
  return cuts
}
