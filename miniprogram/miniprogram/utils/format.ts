import { Slot } from './types';

export const slots: {value: Slot; label: string}[] = [
  {value: 'breakfast', label: '早餐'}, {value: 'lunch', label: '午餐'},
  {value: 'dinner', label: '晚餐'}, {value: 'snack', label: '加餐'},
];

export const nutrientLabels = [
  {key: 'kcal', label: '热量', unit: '千卡'}, {key: 'protein', label: '蛋白质', unit: '克'},
  {key: 'fat', label: '脂肪', unit: '克'}, {key: 'carbs', label: '碳水', unit: '克'},
] as const;

export const round = (value: number) => Math.round(value * 10) / 10;

function chinaNow(): Date {
  return new Date(Date.now() + 8 * 60 * 60 * 1000);
}

export function today(): string {
  return chinaNow().toISOString().slice(0, 10);
}

export function mealSlot(): Slot {
  const hour = chinaNow().getUTCHours();
  if (hour >= 5 && hour < 10) return 'breakfast';
  if (hour >= 10 && hour < 15) return 'lunch';
  if (hour >= 16 && hour < 22) return 'dinner';
  return 'snack';
}

export function addDays(day: string, offset: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function dayLabel(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  return `${date.getUTCMonth() + 1}月${date.getUTCDate()}日 · 周${'日一二三四五六'[date.getUTCDay()]}`;
}

export function selectTab(page: {getTabBar(): WechatMiniprogram.Component.TrivialInstance}, index: number) {
  page.getTabBar()?.setData({ selected: index });
}

export function confirm(title: string, content: string): Promise<boolean> {
  return new Promise((resolve) => wx.showModal({title, content, success: (result) => resolve(result.confirm), fail: () => resolve(false)}));
}
