/** Small dense linear algebra for the geometry fits. Internal: not part of the public API. */

/**
 * Solves A·x = b by Gaussian elimination with partial pivoting. `rows` is the augmented n × (n + 1)
 * matrix [A | b]. Null when A is (near) singular.
 */
export function solveLinear(rows: readonly (readonly number[])[]): number[] | null {
  const n = rows.length;
  const m = rows.map((r) => [...r]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    if (Math.abs(m[pivot][col]) < 1e-12) return null;
    [m[col], m[pivot]] = [m[pivot], m[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = m[r][col] / m[col][col];
      if (factor === 0) continue;
      for (let c = col; c <= n; c++) m[r][c] -= factor * m[col][c];
    }
  }
  return m.map((r, k) => r[n] / r[k]);
}

/** Least squares: minimises |A·x − b|² through the normal equations. */
export function leastSquares(a: readonly (readonly number[])[], b: readonly number[]): number[] | null {
  const n = a[0]?.length ?? 0;
  if (n === 0 || a.length < n) return null;
  const rows: number[][] = [];
  for (let i = 0; i < n; i++) {
    const row = new Array<number>(n + 1).fill(0);
    for (let k = 0; k < a.length; k++) {
      for (let j = 0; j < n; j++) row[j] += a[k][i] * a[k][j];
      row[n] += a[k][i] * b[k];
    }
    rows.push(row);
  }
  return solveLinear(rows);
}
