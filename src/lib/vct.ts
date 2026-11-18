// VCT (Vinyl Composition Tile) stripping and waxing tiered pricing
// Small jobs (< 1,000 sq ft): $2.20/sq ft - higher overhead per sq ft
// Medium jobs (1,000-5,000 sq ft): $2.20 scaling down to $1.50 based on volume
// Large jobs (> 5,000 sq ft): $1.50/sq ft - volume discount
export const getVCTCostPerSqFt = (vctSquareFootage: number): number => {
  if (vctSquareFootage < 1000) {
    return 2.20; // Small job premium
  } else if (vctSquareFootage <= 5000) {
    // Linear interpolation between $2.20 and $1.50 for medium jobs
    const ratio = (vctSquareFootage - 1000) / (5000 - 1000);
    return 2.20 - (ratio * 0.70); // $2.20 down to $1.50
  } else {
    return 1.50; // Large job volume discount
  }
};

/** Strip/wax production rate used only for time estimates (not pricing). */
export const VCT_SQFT_PER_HOUR = 400;

/**
 * VCT is part of the building, not extra on top.
 * 10,000 building + 3,000 VCT → 7,000 principal clean + 3,000 VCT.
 */
export function splitPrincipalAndVctSqFt(
  totalSquareFootage: number,
  hasVCT: boolean,
  vctSquareFootage: number
): { principal: number; vct: number; total: number } {
  const total = Math.max(0, Number(totalSquareFootage) || 0);
  if (!hasVCT) {
    return { principal: total, vct: 0, total };
  }
  const requested = Math.max(0, Number(vctSquareFootage) || 0);
  const vct = Math.min(requested, total);
  return {
    principal: Math.max(0, total - vct),
    vct,
    total,
  };
}
