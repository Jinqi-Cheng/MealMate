import { api, errorMessage, requireSignIn, sessionRevision, signedIn, upload } from '../../utils/api';
import { openDraft } from '../../utils/draft';
import { addDays, dayLabel, nutrientLabels, round, selectTab, today } from '../../utils/format';
import { openPartner, openTextRecord, takeDay } from '../../utils/navigation';
import { compressPhoto, PhotoPermissionError, pickPhoto } from '../../utils/photo';
import { DayPerson, DayResponse, Food, Meal } from '../../utils/types';

interface PendingPhoto {
  path: string;
  day: string;
  revision: number;
}

const macroLabels = nutrientLabels.slice(1);

function containsEstimate(record: Meal) {
  return record.source !== 'manual' || record.foods.some((food) => Boolean(food.assumptions));
}

function energyGoal(kcal: number, target?: number) {
  if (!target) return null;
  return {target, progress: Math.min(100, kcal / target * 100)};
}

function formatPerson(person: DayPerson) {
  return {
    role: person.role,
    label: person.role === 'self' ? '我' : person.name,
    goal: energyGoal(person.totals.kcal, person.goal?.kcal),
    kcal: round(person.totals.kcal),
    estimated: person.records.some(containsEstimate),
    nutrients: macroLabels.map(({key, label, unit}) => ({
      key, label, unit, value: round(person.totals[key]),
    })),
  };
}

function formatRecord(record: Meal, person: DayPerson) {
  return {
    id: record.id,
    owner: `${person.role === 'self' ? '我' : '饭搭子'} · ${person.name}`,
    canEdit: person.role === 'self',
    foodNames: record.foods.map((food) => food.name).join('、'),
    kcal: round(record.foods.reduce((sum, food) => sum + food.kcal, 0)),
    estimated: containsEstimate(record),
    foods: record.foods,
    expanded: false,
  };
}

Page({
  data: {
    day: '', dateText: '', maxDay: '', isToday: true, serial: 0,
    loading: false, error: '', guest: true,
    addMenu: false, photoBusy: '', photoError: '',
    pendingPhoto: null as PendingPhoto | null, photoDescription: '',
    photoSettings: '' as '' | PhotoPermissionError['settings'],
    canOpenAppSettings: typeof wx.openAppAuthorizeSetting === 'function',
    people: [] as ReturnType<typeof formatPerson>[], macroLabels,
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
    this.getTabBar()?.setData({hidden: false});
    this.setData({addMenu: false, pendingPhoto: null, photoDescription: '', photoError: '', photoSettings: ''});
  },

  selectDay(day: string) {
    const now = today();
    if (this.data.day !== day) {
      this.setData({pendingPhoto: null, photoDescription: '', photoError: '', photoSettings: ''});
    }
    this.setData({day, dateText: dayLabel(day), maxDay: now, isToday: day === now});
    void this.refresh();
  },

  async refresh() {
    const serial = this.data.serial + 1;
    const {day} = this.data;
    const guest = !signedIn();
    this.setData({serial, loading: !guest, error: '', people: [], records: [], guest});
    if (guest) return;
    try {
      const result = await api<DayResponse>(`/day/?day=${day}&scope=both`);
      if (serial !== this.data.serial) return;
      const records = result.people.flatMap((person) => person.records.map((record) => formatRecord(record, person)));
      records.sort((first, second) => second.id - first.id);
      const people = result.people.map(formatPerson);
      this.setData({people, records});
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
    if (this.data.photoBusy || this.data.pendingPhoto) return;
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
    this.closeAddMenu();
    if (!this.isCurrent()) return;
    if (method === 'text') void openTextRecord(day);
    else if (method === 'camera' || method === 'album') void this.startPhoto(method, day);
  },

  isCurrent() {
    const pages = getCurrentPages();
    return pages[pages.length - 1] === this;
  },

  async startPhoto(source: 'camera' | 'album', day: string) {
    const wasGuest = !signedIn();
    if (wasGuest && !await requireSignIn('登录后，可以保存照片识别结果。')) return;
    if (this.data.photoBusy || this.data.pendingPhoto || !this.isCurrent()) return;
    const revision = sessionRevision();
    this.setData({photoBusy: '准备照片…', photoError: '', photoSettings: ''});
    try {
      const path = await pickPhoto(source);
      if (!path || !this.isCurrent() || sessionRevision() !== revision) return;
      const compressed = await compressPhoto(path);
      if (this.isCurrent() && this.data.day === day && sessionRevision() === revision) {
        this.setData({pendingPhoto: {path: compressed, day, revision}, photoDescription: ''});
      }
    } catch (error) {
      if (this.isCurrent()) this.setData({
        photoError: errorMessage(error), photoSettings: error instanceof PhotoPermissionError ? error.settings : '',
      });
    } finally {
      this.setData({photoBusy: ''});
      if (wasGuest && this.data.guest && signedIn() && this.isCurrent()) void this.refresh();
    }
  },

  openPhotoSettings() {
    if (this.data.photoSettings === 'miniProgram') wx.openSetting({});
    else if (this.data.photoSettings === 'system' && typeof wx.openAppAuthorizeSetting === 'function') {
      wx.openAppAuthorizeSetting({
        fail: () => this.setData({photoError: '请从手机的「设置 → 微信」开启对应权限。'}),
      });
    }
  },

  changePhotoDescription(event: WechatMiniprogram.Input) {
    this.setData({photoDescription: event.detail.value});
  },

  cancelPhoto() {
    if (!this.data.photoBusy) this.setData({pendingPhoto: null, photoDescription: '', photoError: ''});
  },

  async recognizePhoto() {
    const {pendingPhoto, photoDescription, photoBusy} = this.data;
    if (photoBusy || !pendingPhoto || !this.isCurrent()) return;
    const {path, day, revision} = pendingPhoto;
    if (sessionRevision() !== revision) {
      this.setData({pendingPhoto: null, photoDescription: '', photoError: '请重新登录并选择照片。'});
      return;
    }
    this.setData({photoBusy: '正在识别照片里的食物…', photoError: ''});
    try {
      const {foods} = await upload<{foods: Food[]}>(path, photoDescription.trim());
      if (!this.isCurrent() || !this.data.pendingPhoto || sessionRevision() !== revision) return;
      if (foods.length) {
        this.setData({pendingPhoto: null, photoDescription: ''});
        openDraft({day, source: 'photo', description: '', foods});
      } else {
        this.setData({photoError: '没辨认出食物，可以补充或修改说明后再试。'});
      }
    } catch (error) {
      if (!this.isCurrent() || !this.data.pendingPhoto) return;
      if (sessionRevision() !== revision) {
        this.setData({pendingPhoto: null, photoDescription: ''});
        if (!signedIn()) void this.refresh();
      }
      this.setData({photoError: errorMessage(error)});
    } finally {
      this.setData({photoBusy: ''});
    }
  },
});
