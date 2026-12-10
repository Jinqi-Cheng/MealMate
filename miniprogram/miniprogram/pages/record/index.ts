import { api, errorMessage, requireSignIn, signedIn } from '../../utils/api';
import { emptyFood, openDraft } from '../../utils/draft';
import { dayLabel, today } from '../../utils/format';
import { Food, Source } from '../../utils/types';

Page({
  data: {description: '', busy: '', error: '', focusText: false, day: '', dateText: '', maxDay: ''},

  onLoad(query) {
    const maxDay = today();
    const requestedDay = query.day || '';
    const parsed = new Date(`${requestedDay}T00:00:00Z`);
    const day = requestedDay <= maxDay && Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === requestedDay
      ? requestedDay : maxDay;
    this.setData({day, dateText: dayLabel(day), maxDay, focusText: signedIn()});
  },

  onHide() { this.setData({focusText: false}); },

  isCurrent() {
    const pages = getCurrentPages();
    return pages[pages.length - 1] === this;
  },

  edit(description: string, foods: Food[], source: Source) {
    if (!signedIn() || !this.isCurrent()) return;
    openDraft({day: this.data.day, source, description, foods: foods.length ? foods : [emptyFood()]});
  },

  changeText(event: WechatMiniprogram.Input) { this.setData({description: event.detail.value}); },

  changeDate(event: WechatMiniprogram.PickerChange) {
    const day = String(event.detail.value);
    this.setData({day, dateText: dayLabel(day)});
  },

  async text() {
    const description = this.data.description.trim();
    if (this.data.busy || !description || !await requireSignIn('登录后，可以用文字记录吃过的食物。') || this.data.busy) return;
    this.setData({busy: '正在识别描述…', error: ''});
    try {
      const result = await api<{foods: Food[]}>('/recognition/text/', 'POST', {description});
      if (result.foods.length) this.edit(description, result.foods, 'text');
      else this.setData({error: '这段描述里没有识别到食物。可以补充菜名或手动填写。'});
    } catch (error) { this.setData({error: errorMessage(error)}); }
    finally { this.setData({busy: ''}); }
  },

  async manual() {
    if (!this.data.busy && await requireSignIn('登录后，可以保存你的饮食记录。')) this.edit(this.data.description.trim(), [], 'manual');
  },
});
