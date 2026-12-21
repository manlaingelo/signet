export function wordLineRatio(family: string, measured: number) {
  // Calibrated against the reference Word layout for this Mulish font metric.
  // Its OS/2 Windows ratio (1.362) produced excess pages in the reference.
  return family === 'mulish' && Math.abs(measured - 1.255) < 0.001 ? 1.275 : measured
}
