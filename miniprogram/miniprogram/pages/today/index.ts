import { accountDeleted, api, enableLogin, errorMessage } from '../../utils/api';
import { addDays, dayLabel, nutrientLabels, round, selectTab, slots, today } from '../../utils/format';
import { takeDay } from '../../utils/navigation';
import { DayPerson, DayResponse, Meal, Profile, Scope } from '../../utils/types';

function formatPerson(person: DayPerson) {
  const kcalGoal = person.goal?.kcal;
  return {
    ...person,
    owner: `${person.role === 'self' ? '我' : '饭搭子'} · ${person.name}`,
    kcal: round(person.totals.kcal),
    estimated: person.records.some((record) => record.source !== 'manual'),
    progress: kcalGoal ? Math.min(100, person.totals.kcal / kcalGoal * 100) : 0,
    nutrients: nutrientLabels.slice(1).map(({key, label, unit}) => ({
      key, label, unit, value: round(person.totals[key]), goal: person.goal?.[key] || 0,
    })),
  };
}

function formatMeal(meal: Meal, person: DayPerson) {
  return {
    id: meal.id,
    owner: `${person.role === 'self' ? '我' : '饭搭子'} · ${person.name}`,
    canEdit: person.role === 'self',
    foodNames: meal.foods.map((food) => food.name).join('、'),
    kcal: round(meal.foods.reduce((sum, food) => sum + food.kcal, 0)),
    estimated: meal.source !== 'manual',
    foods: meal.foods,
    expanded: false,
  };
}

Page({
  data: {
    day: '', dateText: '', maxDay: '', isToday: true, scope: 'self' as Scope, serial: 0,
    hasPartner: false, loading: true, error: '', deleted: false,
    people: [] as ReturnType<typeof formatPerson>[],
    groups: [] as {value: string; label: string; meals: ReturnType<typeof formatMeal>[]}[],
  },

  onShow() {
    selectTab(this, 0);
    const now = today();
    const target = takeDay();
    const day = target?.day || (this.data.isToday ? now : this.data.day);
    this.selectDay(day, target?.scope || this.data.scope);
  },

  onPullDownRefresh() { void this.refresh().finally(wx.stopPullDownRefresh); },

  selectDay(day: string, scope: Scope) {
    const now = today();
    this.setData({day, dateText: dayLabel(day), maxDay: now, isToday: day === now, scope});
    void this.refresh();
  },

  async refresh() {
    const serial = this.data.serial + 1;
    const {day, scope} = this.data;
    this.setData({serial, loading: true, error: '', people: [], groups: [], hasPartner: false, deleted: accountDeleted()});
    if (this.data.deleted) {
      this.setData({loading: false});
      return;
    }
    try {
      const profile = await api<Profile>('/me/');
      const selected = profile.partner ? scope : 'self';
      const result = await api<DayResponse>(`/day/?day=${day}&scope=${selected}`);
      if (serial !== this.data.serial) return;
      const groups = slots.map((slot) => ({
        ...slot, meals: result.people.flatMap((person) => person.records.filter((meal) => meal.slot === slot.value).map((meal) => formatMeal(meal, person))),
      })).filter((group) => group.meals.length > 0);
      this.setData({people: result.people.map(formatPerson), groups, hasPartner: Boolean(profile.partner), scope: selected});
    } catch (error) {
      if (serial === this.data.serial) this.setData({error: errorMessage(error)});
    } finally {
      if (serial === this.data.serial) this.setData({loading: false});
    }
  },

  changeScope(event: WechatMiniprogram.TouchEvent) { this.selectDay(this.data.day, event.currentTarget.dataset.scope as Scope); },
  changeDate(event: WechatMiniprogram.PickerChange) { this.selectDay(String(event.detail.value), this.data.scope); },
  previousDay() { this.selectDay(addDays(this.data.day, -1), this.data.scope); },
  nextDay() { if (!this.data.isToday) this.selectDay(addDays(this.data.day, 1), this.data.scope); },

  openMeal(event: WechatMiniprogram.TouchEvent) {
    const {id, own, group, index} = event.currentTarget.dataset;
    if (own) wx.navigateTo({url: `/pages/edit/index?id=${id}`});
    else this.setData({[`groups[${group}].meals[${index}].expanded`]: !this.data.groups[group].meals[index].expanded});
  },

  openSettings() { wx.navigateTo({url: '/pages/settings/index'}); },
  startRecord() { wx.switchTab({url: '/pages/record/index'}); },
  signIn() { enableLogin(); void this.refresh(); },
});
