import { Weight } from './types';

export function weightChart(weights: Weight[], start: string, days: number) {
  const values = weights.map((record) => record.kg);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, 1);
  const midpoint = (min + max) / 2;
  const points = weights.map((record) => {
    const offset = (Date.parse(`${record.day}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000;
    return { ...record, x: 3 + offset / (days - 1) * 94, y: 50 - (record.kg - midpoint) / span * 76 };
  });
  const lines = points.slice(1).map((point, index) => {
    const previous = points[index];
    const dx = (point.x - previous.x) * 6.78;
    const dy = (point.y - previous.y) * 2.1;
    return {day: previous.day, x: previous.x, y: previous.y, length: Math.hypot(dx, dy), angle: Math.atan2(dy, dx) * 180 / Math.PI};
  });
  return {points, lines};
}
