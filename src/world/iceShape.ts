/** Pure outline generator for the irregular pale-blue ice sheet. */

export interface IceOutlinePoint {
  readonly x: number;
  readonly z: number;
}

export const ICE_OUTLINE_SEGMENTS = 144;

export function buildIceOutline(
  radiusX: number,
  radiusZ: number,
  edgeJitter: number,
  segments: number = ICE_OUTLINE_SEGMENTS,
): IceOutlinePoint[] {
  const points: IceOutlinePoint[] = [];
  const meanRadius = (radiusX + radiusZ) / 2;
  const jitterScale = meanRadius > 0 ? edgeJitter / meanRadius : 0;

  for (let i = 0; i < segments; i += 1) {
    const theta = (i / segments) * Math.PI * 2;
    // Three low harmonics keep the silhouette organic without noisy spikes.
    const harmonic =
      0.56 * Math.sin(3 * theta + 0.7) +
      0.28 * Math.sin(5 * theta + 2.1) +
      0.16 * Math.sin(8 * theta + 0.2);
    const radial = 1 + jitterScale * harmonic;
    points.push({
      x: Math.cos(theta) * radiusX * radial,
      z: Math.sin(theta) * radiusZ * radial,
    });
  }

  return points;
}
