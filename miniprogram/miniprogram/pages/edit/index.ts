import { api, errorMessage } from '../../utils/api';
import { clientId, emptyFood, markSaved, takeDraft } from '../../utils/draft';
import { confirm, nutrientLabels, round, slots, today } from '../../utils/format';
import { showDay } from '../../utils/navigation';
import { Food, Meal, MealInput, Slot, Source } from '../../utils/types';

type NutrientKey = typeof nutrientLabels[number]['key'];
type FoodField = 'name' | 'grams' | NutrientKey;

interface FoodForm extends Omit<Food, 'grams' | NutrientKey> {
  grams: string; kcal: string; protein: string; fat: string; carbs: string;
  rates: Partial<Record<NutrientKey, number>>;
  confidenceText: string;
}

const blanks = ['', '低', '中', '高'];
const confidenceKeys = ['', 'low', 'medium', 'high'];

function formFood(food: Food): FoodForm {
  return {
    ...food, grams: food.grams ? String(food.grams) : '',
    kcal: String(food.kcal), protein: String(food.protein), fat: String(food.fat), carbs: String(food.carbs),
    rates: food.grams > 0 ? {kcal: food.kcal / food.grams, protein: food.protein / food.grams, fat: food.fat / food.grams, carbs: food.carbs / food.grams} : {},
    confidenceText: blanks[confidenceKeys.indexOf(food.confidence)],
  };
}

function validAmount(value: string, min: number, max: number): boolean {
  const number = Number(value);
  return /^(?:\d+\.?\d?|\.\d)$/.test(value.trim()) && number >= min && number <= max;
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

function readFood(form: FoodForm, index: number): Food {
  const name = form.name.trim();
  if (!name) throw new Error(`请填写第 ${index + 1} 项食物的名称。`);
  if (!validAmount(form.grams, 0.1, 10000)) throw new Error(`请检查 ${name} 的重量，最多保留一位小数。`);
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
    day: '', maxDay: '', slot: 'lunch' as Slot, source: 'manual' as Source, description: '',
    foods: [] as FoodForm[], slots, nutrients: nutrientLabels,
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

  fill(meal: MealInput) {
    const {day, slot, source, description, foods} = meal;
    this.setData({day, slot, source, description, foods: foods.map(formFood), loading: false, canEdit: true});
  },

  date(event: WechatMiniprogram.PickerChange) { this.setData({day: String(event.detail.value)}); },
  slot(event: WechatMiniprogram.TouchEvent) { this.setData({slot: event.currentTarget.dataset.slot as Slot}); },
  description(event: WechatMiniprogram.Input) { this.setData({description: event.detail.value}); },

  inputFood(event: WechatMiniprogram.Input) {
    const {index, field} = event.currentTarget.dataset as {index: number; field: FoodField};
    const value = event.detail.value;
    const food = this.data.foods[index];
    const changes: Record<string, unknown> = {[`foods[${index}].${field}`]: value};
    if (field !== 'name' && field !== 'grams' && validAmount(value, 0, field === 'kcal' ? 50000 : 10000)) {
      const rates = {...food.rates};
      if (validAmount(food.grams, 0.1, 10000)) rates[field] = Number(value) / Number(food.grams);
      else delete rates[field];
      changes[`foods[${index}].rates`] = rates;
    }
    this.setData(changes);
  },

  adjustWeight(event: WechatMiniprogram.Input) {
    const index = Number(event.currentTarget.dataset.index);
    const food = this.data.foods[index];
    if (food) this.setData({[`foods[${index}]`]: withWeight({...food, grams: event.detail.value})});
  },

  addFood() { if (this.data.foods.length < 12) this.setData({foods: [...this.data.foods, formFood(emptyFood())]}); },
  removeFood(event: WechatMiniprogram.TouchEvent) {
    const index = Number(event.currentTarget.dataset.index);
    if (this.data.foods.length > 1) this.setData({foods: this.data.foods.filter((_, position) => position !== index)});
  },

  async save() {
    if (this.data.saving || !this.data.canEdit) return;
    this.setData({saving: true, error: ''});
    try {
      const {id, key, day, slot, source, description} = this.data;
      const meal: MealInput = {day, slot, source, description, foods: this.data.foods.map(withWeight).map(readFood)};
      if (id) await api(`/meals/${id}/`, 'PUT', meal);
      else {
        await api('/meals/', 'POST', {...meal, client_id: key});
        markSaved();
        showDay(day, 'self');
      }
      if (id) wx.navigateBack();
      wx.showToast({title: '已保存', icon: 'success'});
    } catch (error) { this.setData({error: errorMessage(error)}); }
    finally { this.setData({saving: false}); }
  },

  async remove() {
    if (this.data.saving || !this.data.id || !await confirm('删除这餐？', '这条饮食记录会从日记和统计中移除。')) return;
    this.setData({saving: true, error: ''});
    try { await api(`/meals/${this.data.id}/`, 'DELETE'); wx.navigateBack(); }
    catch (error) { this.setData({error: errorMessage(error)}); }
    finally { this.setData({saving: false}); }
  },
});
