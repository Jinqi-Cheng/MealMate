import { api, errorMessage, requireSignIn, sessionRevision, signedIn, upload } from '../../utils/api';
import { openDraft } from '../../utils/draft';
import { addDays, dayLabel, nutrientLabels, round, selectTab, today } from '../../utils/format';
import { openPartner, openTextRecord, takeDay } from '../../utils/navigation';
import { compressPhoto, pickPhoto } from '../../utils/photo';
import { riceKindFor, ricePortions, servingAmount } from '../../utils/rice';
import { DayPerson, DayResponse, Food, Meal } from '../../utils/types';

const retryPhotos = new WeakMap<object, {path: string; day: string; revision: number}>();
const macroLabels = nutrientLabels.slice(1);

function containsEstimate(record: Meal) {
  return record.source !== 'manual' || record.foods.some((food) => Boolean(food.assumptions));
}

function formatPerson(person: DayPerson) {
  const kcalGoal = person.goal?.kcal;
  return {
    role: person.role,
    label: person.role === 'self' ? '我' : person.name,
    goal: person.goal,
    kcal: round(person.totals.kcal),
    estimated: person.records.some(containsEstimate),
    progress: kcalGoal ? Math.min(100, person.totals.kcal / kcalGoal * 100) : 0,
    nutrients: macroLabels.map(({key, label, unit}) => ({
      key, label, unit, value: round(person.totals[key]), goal: person.goal?.[key] || 0,
    })),
  };
}

function comparison(people: DayPerson[]) {
  return people.length < 2 ? [] : nutrientLabels.map((metric) => ({
    ...metric,
    cells: people.map((person) => ({
      role: person.role,
      value: round(person.totals[metric.key]),
      goal: person.goal?.[metric.key] || 0,
    })),
  }));
}

function formatRecord(record: Meal, person: DayPerson) {
  return {
    id: record.id,
    owner: `${person.role === 'self' ? '我' : '饭搭子'} · ${person.name}`,
    canEdit: person.role === 'self',
    foodNames: record.foods.map((food) => food.name).join('、'),
    kcal: round(record.foods.reduce((sum, food) => sum + food.kcal, 0)),
    estimated: containsEstimate(record),
    foods: record.foods.map((food) => {
      const kind = riceKindFor(food.name);
      const rice = kind && ricePortions[kind];
      const servings = rice && servingAmount(food.grams, rice);
      const portionLabel = rice && servings ? `约 ${servings} ${rice.unit}` : `${food.grams} 克`;
      return {...food, portionLabel};
    }),
    expanded: false,
  };
}

Page({
  data: {
    day: '', dateText: '', maxDay: '', isToday: true, serial: 0,
    loading: false, error: '', guest: true,
    addMenu: false, photoBusy: '', photoError: '', retryPhoto: false,
    people: [] as ReturnType<typeof formatPerson>[], macroLabels,
    comparison: [] as ReturnType<typeof comparison>, hasEstimates: false,
    records: [] as ReturnType<typeof formatRecord>[],
  },

  onShow() {
    selectTab(this, 0);
    const now = today();
    const target = takeDay();
    this.selectDay(target || (this.data.isToday ? now : this.data.day));
  },

  onPullDownRefresh() { void this.refresh().finally(wx.stopPullDownRefresh); },

  onHide() {
    retryPhotos.delete(this);
    this.getTabBar()?.setData({hidden: false});
    this.setData({addMenu: false, retryPhoto: false, photoError: ''});
  },

  selectDay(day: string) {
    const now = today();
    if (this.data.day !== day) {
      retryPhotos.delete(this);
      this.setData({retryPhoto: false, photoError: ''});
    }
    this.setData({day, dateText: dayLabel(day), maxDay: now, isToday: day === now});
    void this.refresh();
  },

  async refresh() {
    const serial = this.data.serial + 1;
    const {day} = this.data;
    const guest = !signedIn();
    this.setData({serial, loading: !guest, error: '', people: [], records: [], comparison: [], hasEstimates: false, guest});
    if (guest) return;
    try {
      const result = await api<DayResponse>(`/day/?day=${day}&scope=both`);
      if (serial !== this.data.serial) return;
      const records = result.people.flatMap((person) => person.records.map((record) => formatRecord(record, person)));
      records.sort((first, second) => second.id - first.id);
      const people = result.people.map(formatPerson);
      this.setData({people, records, comparison: comparison(result.people), hasEstimates: people.some((person) => person.estimated)});
    } catch (error) {
      if (serial === this.data.serial) this.setData(signedIn() ? {error: errorMessage(error)} : {guest: true});
    } finally {
      if (serial === this.data.serial) this.setData({loading: false});
    }
  },

  changeDate(event: WechatMiniprogram.PickerChange) { this.selectDay(String(event.detail.value)); },
  previousDay() { this.selectDay(addDays(this.data.day, -1)); },
  nextDay() { if (!this.data.isToday) this.selectDay(addDays(this.data.day, 1)); },

  openRecord(event: WechatMiniprogram.TouchEvent) {
    const id = Number(event.currentTarget.dataset.id);
    const index = this.data.records.findIndex((record) => record.id === id);
    const record = this.data.records[index];
    if (!record) return;
    if (record.canEdit) wx.navigateTo({url: `/pages/edit/index?id=${id}`});
    else this.setData({[`records[${index}].expanded`]: !record.expanded});
  },

  async openPartner() { await openPartner(); },

  addRecord() {
    if (this.data.photoBusy) return;
    this.getTabBar()?.setData({hidden: true});
    this.setData({addMenu: true});
  },

  closeAddMenu() {
    this.setData({addMenu: false});
    this.getTabBar()?.setData({hidden: false});
  },

  keepAddMenu() { /* Keep swipes inside the overlay from scrolling the diary. */ },

  chooseRecord(event: WechatMiniprogram.TouchEvent) {
    if (!this.data.addMenu) return;
    const {day} = this.data;
    const method = event.currentTarget.dataset.method;
    this.setData({addMenu: false}, () => {
      this.getTabBar()?.setData({hidden: false});
      if (!this.isCurrent()) return;
      if (method === 'text') void openTextRecord(day);
      else if (method === 'camera' || method === 'album') void this.startPhoto(method, day);
    });
  },

  isCurrent() {
    const pages = getCurrentPages();
    return pages[pages.length - 1] === this;
  },

  async startPhoto(source: 'camera' | 'album', day: string) {
    const wasGuest = !signedIn();
    if (wasGuest && !await requireSignIn('登录后，可以保存照片识别结果。')) return;
    if (this.data.photoBusy || !this.isCurrent()) return;
    const revision = sessionRevision();
    retryPhotos.delete(this);
    this.setData({photoBusy: '准备照片…', photoError: '', retryPhoto: false});
    try {
      const path = await pickPhoto(source);
      if (!path || !this.isCurrent() || sessionRevision() !== revision) return;
      const compressed = await compressPhoto(path);
      if (this.isCurrent() && sessionRevision() === revision) await this.recognizePhoto(compressed, day, revision);
    } catch (error) {
      if (this.isCurrent()) this.setData({photoError: errorMessage(error)});
    } finally {
      this.setData({photoBusy: ''});
      if (wasGuest && this.data.guest && signedIn() && this.isCurrent()) void this.refresh();
    }
  },

  async retry() {
    const photo = retryPhotos.get(this);
    if (this.data.photoBusy || !photo || sessionRevision() !== photo.revision) return;
    try { await this.recognizePhoto(photo.path, photo.day, photo.revision); }
    finally { this.setData({photoBusy: ''}); }
  },

  async recognizePhoto(path: string, day: string, revision: number) {
    retryPhotos.delete(this);
    this.setData({photoBusy: '正在识别照片里的食物…', photoError: '', retryPhoto: false});
    try {
      const {foods} = await upload<{foods: Food[]}>(path);
      if (!this.isCurrent() || sessionRevision() !== revision) return;
      if (foods.length) openDraft({day, source: 'photo', description: '', foods});
      else this.setData({photoError: '照片里没能辨认出食物，请重拍或改用文字。'});
    } catch (error) {
      if (!this.isCurrent()) return;
      if (sessionRevision() === revision) retryPhotos.set(this, {path, day, revision});
      if (!signedIn()) void this.refresh();
      this.setData({photoError: errorMessage(error), retryPhoto: retryPhotos.has(this)});
    }
  },
});
