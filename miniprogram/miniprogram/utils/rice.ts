import { Nutrients } from './types';

interface RiceNutrition {
  name: string;
  per100g: Nutrients;
}

export type RiceKind = 'raw' | 'cooked';

// White rice nutrition per 100 g, USDA SR28 entries 20044 and 20445.
export const riceNutrition: Record<RiceKind, RiceNutrition> = {
  raw: {name: '生米',
    per100g: {kcal: 365, protein: 7.13, fat: 0.66, carbs: 79.95}},
  cooked: {name: '熟米饭',
    per100g: {kcal: 130, protein: 2.69, fat: 0.28, carbs: 28.17}},
};

export function riceKindFor(name: string): RiceKind | '' {
  const plain = name.trim().replace(/[\s（）()]/g, '');
  if (/^(?:(?:生|干|未煮(?:熟)?)(?:大米|白米|白大米|米饭|米)|(?:大米|白米)(?:生重|生)?|米饭生重?|生重(?:大米|白米))$/.test(plain)) return 'raw';
  if (/^(?:熟米饭|熟白米饭|熟白米|熟大米|米饭|白米饭|白饭|(?:米饭|白米饭|大米|白米)熟重?|蒸(?:白)?米饭)$/.test(plain)) return 'cooked';
  return '';
}
