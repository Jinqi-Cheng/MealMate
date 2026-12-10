import { api, errorMessage } from '../../utils/api';
import { clientId, emptyFood, takeDraft } from '../../utils/draft';
import { confirm, nutrientLabels, round, today } from '../../utils/format';
import { showDay } from '../../utils/navigation';
import { RiceKind, riceKindFor, ricePortions, servingAmount } from '../../utils/rice';
import { Food, Meal, MealInput, Slot, Source } from '../../utils/types';

type NutrientKey = typeof nutrientLabels[number]['key'];
type FoodField = 'name' | NutrientKey;

interface FoodForm extends Omit<Food, 'grams' | NutrientKey> {
  rowId: number;
  riceKind: RiceKind | '';
  unit: '克' | '碗' | '杯';
  amount: string;
  grams: string; kcal: string; protein: string; fat: string; carbs: string;
  rates: Partial<Record<NutrientKey, number>>;
  confidenceText: string;
  expanded: boolean;
}

const blanks = ['', '低', '中', '高'];
const confidenceKeys = ['', 'low', 'medium', 'high'];
let nextRowId = 0;

function formFood(food: Food, expanded = false): FoodForm {
  const riceKind = riceKindFor(food.name);
  const rice = riceKind && ricePortions[riceKind];
  const grams = food.grams ? String(food.grams) : '';
  const servings = rice ? servingAmount(food.grams, rice) : 0;
  return {
    ...food, rowId: ++nextRowId, grams, riceKind,
    unit: rice && servings ? rice.unit : '克', amount: servings ? String(servings) : grams,
    kcal: String(food.kcal), protein: String(food.protein), fat: String(food.fat), carbs: String(food.carbs),
    rates: food.grams > 0 ? {kcal: food.kcal / food.grams, protein: food.protein / food.grams, fat: food.fat / food.grams, carbs: food.carbs / food.grams} : {},
    confidenceText: blanks[confidenceKeys.indexOf(food.confidence)],
    expanded,
  };
}

function validAmount(value: string, min: number, max: number, decimals = 1): boolean {
  const number = Number(value);
  const pattern = decimals === 1 ? /^(?:\d+\.?\d?|\.\d)$/ : /^(?:\d+\.?\d{0,2}|\.\d{1,2})$/;
  return pattern.test(value.trim()) && number >= min && number <= max;
}

function withWeight(food: FoodForm): FoodForm {
  if (!validAmount(food.grams, 0.1, 10000)) return food;
  const grams = Number(food.grams);
  const adjusted = {...food, rates: {...food.rates}};
  for (const {key} of nutrientLabels) {
    if (!validAmount(food[key], 0, key === 'kcal' ? 50000 : 10000)) continue;
    const rate = food.rates[key];
    if (rate === undefined) adjusted.rates[key] = Number(food[key]) / grams;
    else adjusted[key] = String(round(rate * grams));
  }
  return adjusted;
}

function withRiceKind(food: FoodForm, kind: RiceKind, name: string): FoodForm {
  const rice = ricePortions[kind];
  const keepGrams = food.riceKind && food.unit === '克';
  const servings = food.unit !== '克' && validAmount(food.amount, 0.01, 10000 / rice.grams, 2) ? Number(food.amount) : 0;
  const grams = servings ? round(servings * rice.grams) : Number(food.grams) || rice.grams;
  const rates = {kcal: rice.per100g.kcal / 100, protein: rice.per100g.protein / 100,
    fat: rice.per100g.fat / 100, carbs: rice.per100g.carbs / 100};
  return withWeight({...food, name, riceKind: kind, unit: keepGrams ? '克' : rice.unit,
    amount: String(keepGrams ? grams : servingAmount(grams, rice)), grams: String(grams), rates,
    kcal: '0', protein: '0', fat: '0', carbs: '0', confidence: '', confidenceText: '',
    assumptions: `营养按普通白米估算。${rice.basis}。米种和盛装方式会影响结果。`,
  });
}

function withName(food: FoodForm, name: string): FoodForm {
  const kind = riceKindFor(name);
  if (kind === food.riceKind) return {...food, name};
  if (!kind) return {...food, name, riceKind: '', unit: '克', amount: food.grams};
  return withRiceKind(food, kind, name);
}

function readFood(form: FoodForm, index: number): Food {
  const name = form.name.trim();
  if (!name) throw new Error(`请填写第 ${index + 1} 项食物的名称。`);
  if (!validAmount(form.grams, 0.1, 10000)) {
    throw new Error(form.unit === '克' ? `请检查 ${name} 的重量，最多保留一位小数。` : `请检查 ${name} 的份量，最多保留两位小数。`);
  }
  for (const {key, label} of nutrientLabels) {
    if (!validAmount(form[key], 0, key === 'kcal' ? 50000 : 10000)) throw new Error(`请检查 ${name} 的${label}，最多保留一位小数。`);
  }
  return {
    name, grams: Number(form.grams), kcal: Number(form.kcal), protein: Number(form.protein),
    fat: Number(form.fat), carbs: Number(form.carbs), confidence: form.confidence, assumptions: form.assumptions,
  };
}

Page({
  data: {
    id: 0, key: '', loading: true, canEdit: false, saving: false, error: '',
    day: '', maxDay: '', slot: null as Slot | null, source: 'manual' as Source, description: '', noteOpen: false,
    foods: [] as FoodForm[], nutrients: nutrientLabels, ricePortions,
  },

  onLoad(query) {
    const id = Number(query.id || 0);
    this.setData({id, key: clientId(), maxDay: today()});
    const draft = takeDraft();
    if (id) void this.reload();
    else if (draft) this.fill(draft);
    else this.setData({loading: false, error: '请返回记录页重新开始。'});
  },

  async reload() {
    this.setData({loading: true, error: '', canEdit: false});
    try { this.fill(await api<Meal>(`/meals/${this.data.id}/`)); }
    catch (error) { this.setData({loading: false, error: errorMessage(error)}); }
  },

  fill(meal: MealInput & {slot?: Slot}) {
    const {day, slot = null, source, description, foods} = meal;
    this.setData({day, slot, source, description,
      foods: foods.map((food) => formFood(food, !food.name)), loading: false, canEdit: true});
  },

  date(event: WechatMiniprogram.PickerChange) { this.setData({day: String(event.detail.value)}); },
  description(event: WechatMiniprogram.Input) { this.setData({description: event.detail.value}); },
  toggleNote() { this.setData({noteOpen: !this.data.noteOpen}); },

  toggleFood(event: WechatMiniprogram.TouchEvent) {
    const index = Number(event.currentTarget.dataset.index);
    const food = this.data.foods[index];
    if (food) this.setData({[`foods[${index}].expanded`]: !food.expanded});
  },

  inputFood(event: WechatMiniprogram.Input) {
    const {index, field} = event.currentTarget.dataset as {index: number; field: FoodField};
    const value = event.detail.value;
    const food = this.data.foods[index];
    const changes: Record<string, unknown> = {[`foods[${index}].${field}`]: value};
    if (field !== 'name' && validAmount(value, 0, field === 'kcal' ? 50000 : 10000)) {
      const rates = {...food.rates};
      if (validAmount(food.grams, 0.1, 10000)) rates[field] = Number(value) / Number(food.grams);
      else delete rates[field];
      changes[`foods[${index}].rates`] = rates;
    }
    this.setData(changes);
  },

  applyName(event: WechatMiniprogram.Input) {
    const index = Number(event.currentTarget.dataset.index);
    const food = this.data.foods[index];
    if (food) this.setData({[`foods[${index}]`]: withName(food, event.detail.value.trim())});
  },

  adjustPortion(event: WechatMiniprogram.Input) {
    const index = Number(event.currentTarget.dataset.index);
    const food = this.data.foods[index];
    if (!food) return;
    const amount = event.detail.value;
    const rice = food.riceKind && ricePortions[food.riceKind];
    if (!rice || food.unit === '克') {
      this.setData({[`foods[${index}]`]: withWeight({...food, amount, grams: amount})});
    } else {
      const grams = validAmount(amount, 0.01, 10000 / rice.grams, 2) ? String(round(Number(amount) * rice.grams)) : '';
      const assumptions = food.assumptions || `份量估算。${rice.basis}。`;
      this.setData({[`foods[${index}]`]: withWeight({...food, amount, grams, assumptions})});
    }
  },

  switchRiceKind(event: WechatMiniprogram.TouchEvent) {
    const index = Number(event.currentTarget.dataset.index);
    const kind = event.currentTarget.dataset.kind as RiceKind;
    const food = this.data.foods[index];
    if (food && food.riceKind !== kind) this.setData({[`foods[${index}]`]: withRiceKind(food, kind, ricePortions[kind].name)});
  },

  toggleUnit(event: WechatMiniprogram.TouchEvent) {
    const index = Number(event.currentTarget.dataset.index);
    const food = this.data.foods[index];
    if (!food?.riceKind) return;
    const rice = ricePortions[food.riceKind];
    const unit = food.unit === '克' ? rice.unit : '克';
    const servings = validAmount(food.grams, 0.1, 10000) ? servingAmount(Number(food.grams), rice) : 0;
    if (unit !== '克' && food.grams && !servings) return;
    const amount = unit === '克' ? food.grams : servings ? String(servings) : '';
    this.setData({[`foods[${index}]`]: {...food, unit, amount}});
  },

  addFood() { if (this.data.foods.length < 12) this.setData({foods: [...this.data.foods, formFood(emptyFood(), true)]}); },
  removeFood(event: WechatMiniprogram.TouchEvent) {
    const index = Number(event.currentTarget.dataset.index);
    if (this.data.foods.length > 1) this.setData({foods: this.data.foods.filter((_, position) => position !== index)});
  },

  async save() {
    if (this.data.saving || !this.data.canEdit) return;
    this.setData({saving: true, error: ''});
    try {
      const {id, key, day, slot, source, description} = this.data;
      // Existing records keep their value for older API clients.
      const foods = this.data.foods.map((food, index) => readFood(withWeight(withName(food, food.name.trim())), index));
      const meal = {day, slot: slot ?? 'snack', source, description, foods};
      if (id) await api(`/meals/${id}/`, 'PUT', meal);
      else {
        await api('/meals/', 'POST', {...meal, client_id: key});
        showDay(day);
      }
      if (id) wx.navigateBack();
      wx.showToast({title: '已保存', icon: 'success'});
    } catch (error) { this.setData({error: errorMessage(error)}); }
    finally { this.setData({saving: false}); }
  },

  async remove() {
    if (this.data.saving || !this.data.id || !await confirm('删除记录？', '这条记录会从日记和统计中移除。')) return;
    this.setData({saving: true, error: ''});
    try { await api(`/meals/${this.data.id}/`, 'DELETE'); wx.navigateBack(); }
    catch (error) { this.setData({error: errorMessage(error)}); }
    finally { this.setData({saving: false}); }
  },
});
