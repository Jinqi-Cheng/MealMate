export type Scope = 'self' | 'partner' | 'both';
export type Role = Exclude<Scope, 'both'>;
export type Slot = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export type Source = 'photo' | 'text' | 'manual';
export type Confidence = '' | 'low' | 'medium' | 'high';

export interface Nutrients { kcal: number; protein: number; fat: number; carbs: number }
export interface Food extends Nutrients { name: string; grams: number; confidence: Confidence; assumptions: string }
export interface MealInput { day: string; slot: Slot; source: Source; description: string; foods: Food[] }
export interface Meal extends MealInput { id: number }
export interface Profile { name: string; partner: {name: string; bound_at: string} | null }
export interface DayPerson { name: string; role: Role; totals: Nutrients; goal: Nutrients | null; records: Meal[] }
export interface DayResponse { day: string; people: DayPerson[] }
export interface TrendPoint extends Nutrients { day: string; records: number }
export interface TrendPerson { name: string; role: Role; points: TrendPoint[] }
export interface Weight { day: string; kg: number }
export interface TrendResponse { people: TrendPerson[]; weights: Weight[]; start: string; end: string }
