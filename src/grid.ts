// grid.ts · 格子坐标系
// -----------------------------------------------------------------------------
// 与 Step 3 完全一致。grid.ts 一旦稳定，后面几步都直接沿用，不再改动。
// -----------------------------------------------------------------------------

export const GRID_SIZE = 20

export function cellToWorldX(col: number): number {
  return col
}

export function cellToWorldZ(row: number): number {
  return row
}

export const GRID_CENTER = (GRID_SIZE - 1) / 2
