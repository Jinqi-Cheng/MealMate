import { Nutrients } from './types';

interface RicePortion {
  name: string;
  unit: '杯' | '碗';
  grams: number;
  basis: string;
  per100g: Nutrients;
}

export type RiceKind = 'raw' | 'cooked';

// White rice nutrition per 100 g, USDA SR28 entries 20044 and 20445.
export const ricePortions: Record<RiceKind, RicePortion> = {
  raw: {name: '生米', unit: '杯', grams: 150, basis: '1 量米杯 180 mL ≈ 150 克',
    per100g: {kcal: 365, protein: 7.13, fat: 0.66, carbs: 79.95}},
  cooked: {name: '熟米饭', unit: '碗', grams: 165, basis: '1 家用碗 250 mL · 松盛约 165 克',
    per100g: {kcal: 130, protein: 2.69, fat: 0.28, carbs: 28.17}},
};

export function riceKindFor(name: string): RiceKind | '' {
  const plain = name.trim().replace(/[\s（）()]/g, '');
  if (/^(?:(?:生|干|未煮(?:熟)?)(?:大米|白米|白大米|米饭|米)|(?:大米|白米)(?:生重|生)?|米饭生重?|生重(?:大米|白米))$/.test(plain)) return 'raw';
  if (/^(?:熟米饭|熟白米饭|熟白米|熟大米|米饭|白米饭|白饭|(?:米饭|白米饭|大米|白米)熟重?|蒸(?:白)?米饭)$/.test(plain)) return 'cooked';
  return '';
}

export function servingAmount(grams: number, rice: RicePortion): number {
  return Math.round(grams / rice.grams * 100) / 100;
}
