import { api, errorMessage } from '../../utils/api';
import { weightChart } from '../../utils/chart';
import { confirm, dayLabel, nutrientLabels, round, selectTab, today } from '../../utils/format';
import { showDay } from '../../utils/navigation';
import { Profile, Scope, TrendPoint, TrendResponse, Weight } from '../../utils/types';

type Metric = typeof nutrientLabels[number]['key'];

function bars(points: TrendPoint[], metric: Metric, max: number) {
  return points.map((point) => ({
    day: point.day, height: point.records ? Math.max(2, point[metric] / max * 100) : 0,
    label: `${dayLabel(point.day)}，${point.records ? point[metric] : '无记录'}`,
  }));
}

Page({
  data: {
    loading: true, error: '', serial: 0, days: 7, scope: 'self' as Scope, metric: 'kcal' as Metric,
    hasPartner: false, metrics: nutrientLabels, chartUnit: '千卡', chartMax: 0, dateRange: '',
    people: [] as {role: string; name: string; average: number | null; bars: ReturnType<typeof bars>}[],
    weightForm: false, weightDay: '', maxDay: '', kg: '', savingWeight: false, weightError: '',
    weights: [] as Weight[], graph: weightChart([], '', 7), recent: [] as Weight[],
  },

  onShow() {
    selectTab(this, 2);
    this.setData({maxDay: today(), weightForm: false, weightDay: today(), weightError: '', kg: ''});
    void this.refresh();
  },

  async refresh() {
    const serial = this.data.serial + 1;
    const {days, scope, metric} = this.data;
    this.setData({serial, loading: true, error: '', people: [], weights: [], recent: [], hasPartner: false});
    try {
      const profile = await api<Profile>('/me/');
      const selected = profile.partner ? scope : 'self';
      const result = await api<TrendResponse>(`/trends/?days=${days}&scope=${selected}`);
      if (serial !== this.data.serial) return;
      const max = Math.max(1, ...result.people.flatMap((person) => person.points.map((point) => point[metric])));
      const people = result.people.map((person) => {
        const logged = person.points.filter((point) => point.records > 0);
        const average = logged.length ? round(logged.reduce((sum, point) => sum + point[metric], 0) / logged.length) : null;
        return {...person, average, bars: bars(person.points, metric, max)};
      });
      this.setData({
        people, hasPartner: Boolean(profile.partner), scope: selected, chartMax: round(max),
        dateRange: `${result.start.slice(5)} 至 ${result.end.slice(5)}`,
        chartUnit: metric === 'kcal' ? '千卡' : '克',
        weights: result.weights, recent: [...result.weights].reverse(),
        graph: weightChart(result.weights, result.start, days),
      });
    } catch (error) { if (serial === this.data.serial) this.setData({error: errorMessage(error)}); }
    finally { if (serial === this.data.serial) this.setData({loading: false}); }
  },

  changeRange(event: WechatMiniprogram.TouchEvent) { this.setData({days: Number(event.currentTarget.dataset.days)}); void this.refresh(); },
  changeMetric(event: WechatMiniprogram.TouchEvent) { this.setData({metric: event.currentTarget.dataset.metric as Metric}); void this.refresh(); },
  changeScope(event: WechatMiniprogram.TouchEvent) {
    this.setData({scope: event.currentTarget.dataset.scope as Scope, weightForm: false, kg: ''});
    void this.refresh();
  },
  openDay(event: WechatMiniprogram.TouchEvent) { showDay(String(event.currentTarget.dataset.day), this.data.scope); },
  pickDay(event: WechatMiniprogram.PickerChange) { showDay(String(event.detail.value), this.data.scope); },

  openWeight() { this.setWeightDay(today()); },
  editWeight(event: WechatMiniprogram.TouchEvent) { this.setWeightDay(String(event.currentTarget.dataset.day)); },
  pickWeightDay(event: WechatMiniprogram.PickerChange) { this.setWeightDay(String(event.detail.value)); },
  inputWeight(event: WechatMiniprogram.Input) { this.setData({kg: event.detail.value}); },
  cancelWeight() { this.setData({weightForm: false, kg: '', weightError: ''}); },

  setWeightDay(day: string) {
    if (this.data.savingWeight) return;
    const entry = this.data.weights.find((weight) => weight.day === day);
    this.setData({weightDay: day, kg: entry ? String(entry.kg) : '', weightForm: true, weightError: ''});
  },

  async saveWeight() {
    if (this.data.savingWeight) return;
    const {weightDay, kg} = this.data;
    if (!/^\d+(?:\.\d)?$/.test(kg) || Number(kg) < 1 || Number(kg) > 650) {
      this.setData({weightError: '请输入 1 到 650 公斤的体重，最多一位小数。'});
      return;
    }
    this.setData({savingWeight: true, weightError: ''});
    try { await api('/weight/', 'PUT', {day: weightDay, kg: Number(kg)}); this.cancelWeight(); await this.refresh(); }
    catch (error) { this.setData({weightError: errorMessage(error)}); }
    finally { this.setData({savingWeight: false}); }
  },

  async deleteWeight(event: WechatMiniprogram.TouchEvent) {
    if (this.data.savingWeight || !await confirm('删除这次体重？', '这条记录会从体重曲线中移除。')) return;
    this.setData({savingWeight: true, weightError: ''});
    try { await api(`/weight/?day=${event.currentTarget.dataset.day}`, 'DELETE'); this.cancelWeight(); await this.refresh(); }
    catch (error) { this.setData({weightError: errorMessage(error)}); }
    finally { this.setData({savingWeight: false}); }
  },
});
