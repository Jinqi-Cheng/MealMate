import { addDays, round } from './format';
import { TrendPerson } from './types';

export function weightChart(person: TrendPerson | undefined, start: string, days: number) {
  if (!person?.weights.length) return {points: [], lines: [], goalY: null, ticks: [], dates: []};
  const values = person.weights.map((record) => record.kg);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const idealStep = Math.max(0.5, (high - low) / 2);
  const magnitude = 10 ** Math.floor(Math.log10(idealStep));
  const step = magnitude * ([1, 2, 2.5, 5, 10].find((size) => size * magnitude >= idealStep) ?? 10);
  const bottom = Math.floor(low / step) * step;
  const intervals = Math.max(2, Math.ceil((high - bottom) / step));
  const top = bottom + intervals * step;
  const yAt = (kg: number) => 8 + (top - kg) / (top - bottom) * 84;
  const ticks = Array.from({length: intervals + 1}, (_, index) => {
    const kg = top - index * step;
    return {kg: round(kg), y: yAt(kg)};
  });
  const xAt = (offset: number) => 3 + offset / (days - 1) * 94;
  const dates = [0, Math.round((days - 1) / 2), days - 1].map((offset) => ({
    label: addDays(start, offset).slice(5), x: xAt(offset),
  }));
  const startTime = Date.parse(`${start}T00:00:00Z`);
  const points = person.weights.map(({day, kg}) => {
    const offset = (Date.parse(`${day}T00:00:00Z`) - startTime) / 86400000;
    return {day, x: xAt(offset), y: yAt(kg)};
  });
  const lines = points.slice(1).map((point, index) => {
    const previous = points[index];
    // The plot is 584 by 210 rpx after reserving the y-axis column and its gap.
    const dx = (point.x - previous.x) * 5.84;
    const dy = (point.y - previous.y) * 2.1;
    return {...previous, length: Math.hypot(dx, dy), angle: Math.atan2(dy, dx) * 180 / Math.PI};
  });
  const goal = person.weight_goal;
  const goalY = goal !== null && goal >= bottom && goal <= top ? yAt(goal) : null;
  return {points, lines, goalY, ticks, dates};
}
