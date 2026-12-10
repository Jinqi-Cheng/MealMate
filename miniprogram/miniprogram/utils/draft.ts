import { Food, MealInput } from './types';

let draft: MealInput | undefined;
let recordSaved = false;

export const emptyFood = (): Food => ({name: '', grams: 0, kcal: 0, protein: 0, fat: 0, carbs: 0, confidence: '', assumptions: ''});

export function openDraft(value: MealInput) {
  draft = value;
  wx.navigateTo({url: '/pages/edit/index', fail: () => { draft = undefined; wx.showToast({title: '无法打开编辑页', icon: 'none'}); }});
}

export function takeDraft(): MealInput | undefined {
  const pending = draft;
  draft = undefined;
  return pending;
}

export function markSaved() { recordSaved = true; }

export function takeSaved(): boolean {
  const saved = recordSaved;
  recordSaved = false;
  return saved;
}

export function clientId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (key) => {
    const digit = Math.floor(Math.random() * 16);
    return (key === 'x' ? digit : 8 + digit % 4).toString(16);
  });
}
