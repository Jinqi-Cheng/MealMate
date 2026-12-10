import { api, errorMessage, requireSignIn, signedIn } from '../../utils/api';
import { weightChart } from '../../utils/chart';
import { confirm, dayLabel, nutrientLabels, round, selectTab, today } from '../../utils/format';
import { showDay } from '../../utils/navigation';
import { TrendResponse, Weight } from '../../utils/types';

type TrendSource = Pick<TrendResponse, 'people'>;
type Metric = typeof nutrientLabels[number];
const ranges = [{days: 7, label: '近 7 天'}, {days: 30, label: '近 30 天'}];

function intakeChart(source: TrendSource, metric: Metric) {
  const points = source.people.flatMap((person) => person.points).filter((point) => point.records > 0);
  const max = Math.max(1, ...points.map((point) => point[metric.key]));
  const series = source.people.map((person) => {
    const logged = person.points.filter((point) => point.records > 0);
    return {
      role: person.role,
      label: person.role === 'self' ? '我' : person.name,
      average: logged.length ? round(logged.reduce((sum, point) => sum + point[metric.key], 0) / logged.length) : null,
      byDay: new Map(logged.map((point) => [point.day, point[metric.key]])),
    };
  });
  const columns = (source.people[0]?.points ?? []).map(({day}) => {
    const bars = series.map(({role, label, byDay}) => {
      const amount = byDay.get(day);
      return {role, height: amount === undefined ? 0 : Math.max(2, amount / max * 100),
        description: `${label}${amount === undefined ? '无记录' : ' ' + round(amount) + ' ' + metric.unit}`};
    });
    return {day, bars, label: [dayLabel(day), ...bars.map((bar) => bar.description)].join('，')};
  });
  return {
    series: series.map(({role, label, average}) => ({role, label, average})),
    columns, hasPoints: points.length > 0, max: round(max),
  };
}

Page({
  data: {
    loading: false, guest: true, error: '', serial: 0, rangeIndex: 0, metricIndex: 0,
    ranges, metrics: nutrientLabels, dateRange: '', source: null as TrendSource | null,
    intake: intakeChart({people: []}, nutrientLabels[0]),
    weightForm: false, weightDay: '', maxDay: '', kg: '', savingWeight: false, weightError: '',
    weights: [] as Weight[], graph: weightChart([], '', 7), recent: [] as Weight[],
  },

  onShow() {
    selectTab(this, 1);
    this.setData({maxDay: today(), weightForm: false, weightDay: today(), weightError: '', kg: ''});
    void this.refresh();
  },

  async refresh() {
    const serial = this.data.serial + 1;
    const days = ranges[this.data.rangeIndex].days;
    const guest = !signedIn();
    this.setData({serial, loading: !guest, guest, error: '', source: null, weights: [], recent: [],
      intake: intakeChart({people: []}, nutrientLabels[this.data.metricIndex]), graph: weightChart([], '', days)});
    if (guest) return;
    try {
      const result = await api<TrendResponse>(`/trends/?days=${days}&scope=both`);
      if (serial !== this.data.serial) return;
      const source = {people: result.people};
      this.setData({
        source, intake: intakeChart(source, nutrientLabels[this.data.metricIndex]),
        dateRange: `${result.start.slice(5)} 至 ${result.end.slice(5)}`,
        weights: result.weights, recent: [...result.weights].reverse(),
        graph: weightChart(result.weights, result.start, days),
      });
    } catch (error) { if (serial === this.data.serial) this.setData(signedIn() ? {error: errorMessage(error)} : {guest: true}); }
    finally { if (serial === this.data.serial) this.setData({loading: false}); }
  },

  changeRange(event: WechatMiniprogram.PickerChange) {
    const rangeIndex = Number(event.detail.value);
    if (!ranges[rangeIndex] || rangeIndex === this.data.rangeIndex) return;
    this.setData({rangeIndex});
    return this.refresh();
  },
  changeMetric(event: WechatMiniprogram.PickerChange) {
    const metricIndex = Number(event.detail.value);
    const metric = nutrientLabels[metricIndex];
    if (!metric || metricIndex === this.data.metricIndex) return;
    const {source} = this.data;
    this.setData({metricIndex, ...(source ? {intake: intakeChart(source, metric)} : {})});
  },
  openDay(event: WechatMiniprogram.TouchEvent) { showDay(String(event.currentTarget.dataset.day)); },
  pickDay(event: WechatMiniprogram.PickerChange) { showDay(String(event.detail.value)); },

  async openWeight() {
    if (!await requireSignIn('登录后，可以保存自己的体重曲线。')) return;
    if (this.data.guest) await this.refresh();
    if (signedIn()) this.setWeightDay(today());
  },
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
