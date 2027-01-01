/**
 * Screen point -> board point for a board drawn in perspective. The board's four
 * corners as they appear on screen define a homography (projective map) from the
 * unit square; inverting it turns a pointer position back into board coordinates.
 */
export type Pt = { x: number; y: number };

/** Matrix [a, b, c, d, e, f, g, h] mapping unit (u, v) to screen: x = (au+bv+c)/(gu+hv+1), y = (du+ev+f)/(gu+hv+1). */
export function squareToQuad(q: [Pt, Pt, Pt, Pt]): number[] {
  const [p0, p1, p2, p3] = q; // (0,0) (1,0) (1,1) (0,1)
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
  let g = 0, h = 0;
  if (Math.abs(dx3) > 1e-9 || Math.abs(dy3) > 1e-9) {
    const det = dx1 * dy2 - dx2 * dy1;
    g = (dx3 * dy2 - dx2 * dy3) / det;
    h = (dx1 * dy3 - dx3 * dy1) / det;
  }
  return [p1.x - p0.x + g * p1.x, p3.x - p0.x + h * p3.x, p0.x, p1.y - p0.y + g * p1.y, p3.y - p0.y + h * p3.y, p0.y, g, h];
}

/** Inverse of squareToQuad: screen point -> (u, v), where the board is 0..1 on both axes. */
export function quadToSquare(q: [Pt, Pt, Pt, Pt], p: Pt): Pt {
  const [a, b, c, d, e, f, g, h] = squareToQuad(q);
  // Invert [[a b c][d e f][g h 1]] (adjugate; the determinant cancels in the division).
  const A = e - f * h, B = c * h - b, C = b * f - c * e;
  const D = f * g - d, E = a - c * g, F = c * d - a * f;
  const G = d * h - e * g, H = b * g - a * h, I = a * e - b * d;
  const w = G * p.x + H * p.y + I;
  return { x: (A * p.x + B * p.y + C) / w, y: (D * p.x + E * p.y + F) / w };
}
