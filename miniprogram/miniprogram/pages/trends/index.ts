import { api, errorMessage, requireSignIn, signedIn } from '../../utils/api';
import { weightChart } from '../../utils/chart';
import { addDays, confirm, dayLabel, nutrientLabels, round, selectTab, today } from '../../utils/format';
import { showDay } from '../../utils/navigation';
import { Role, TrendPerson, TrendResponse } from '../../utils/types';

type Metric = typeof nutrientLabels[number];
const ranges = [{days: 7, label: '近 7 天'}, {days: 30, label: '近 30 天'}];

type ChartPerson = TrendPerson & {label: string};

function intakeChart(people: ChartPerson[], metric: Metric) {
  const points = people.flatMap((person) => person.points).filter((point) => point.records > 0);
  const goals = metric.key === 'kcal' ? people.flatMap((person) => person.kcal_goal ? [{
    role: person.role, label: person.label, value: person.kcal_goal,
  }] : []) : [];
  const peak = Math.max(1, ...goals.map(({value}) => value * 1.04), ...points.map((point) => point[metric.key]));
  const step = 10 ** Math.floor(Math.log10(peak)) / 2;
  const max = Math.ceil(peak / step) * step;
  const series = people.map((person) => {
    const logged = person.points.filter((point) => point.records > 0);
    return {
      role: person.role,
      label: person.label,
      byDay: new Map(logged.map((point) => [point.day, point[metric.key]])),
    };
  });
  const columns = (people[0]?.points ?? []).map(({day}) => {
    const bars = series.map(({role, label, byDay}) => {
      const amount = byDay.get(day);
      return {role, height: amount === undefined ? 0 : Math.max(2, amount / max * 100),
        description: `${label}${amount === undefined ? '无记录' : ' ' + round(amount) + ' ' + metric.unit}`};
    });
    return {day, bars, label: [dayLabel(day), ...bars.map((bar) => bar.description)].join('，')};
  });
  return {
    series: series.map(({role, label}) => ({role, label})),
    columns, hasPoints: points.length > 0, max,
    sharedGoal: goals.length === 2 && goals[0].value === goals[1].value,
    goals: goals.map((goal) => ({...goal, position: goal.value / max * 100})),
  };
}

function weightView(people: TrendPerson[], role: Role, start: string, days: number) {
  const person = people.find((item) => item.role === role) ?? people.find((item) => item.role === 'self');
  return {
    weightRole: person?.role ?? 'self',
    weightGoal: person?.weight_goal ?? null,
    graph: weightChart(person, start, days),
    recent: person ? [...person.weights].reverse() : [],
  };
}

Page({
  data: {
    loading: false, guest: true, error: '', serial: 0, rangeIndex: 0, metricIndex: 0,
    ranges, metrics: nutrientLabels, rangeStart: '', chartStart: '', chartEnd: '', people: [] as ChartPerson[],
    intake: intakeChart([], nutrientLabels[0]),
    weightForm: false, weightDay: '', maxDay: '', kg: '', savingWeight: false, weightError: '',
    ...weightView([], 'self', '', 7),
  },

  onShow() {
    selectTab(this, 1);
    this.setData({maxDay: today(), weightRole: 'self', weightForm: false, weightDay: today(), weightError: '', kg: ''});
    void this.refresh();
  },

  async refresh() {
    const serial = this.data.serial + 1;
    const days = ranges[this.data.rangeIndex].days;
    const guest = !signedIn();
    this.setData({serial, loading: !guest, guest, error: '', people: [], rangeStart: '',
      intake: intakeChart([], nutrientLabels[this.data.metricIndex]),
      ...weightView([], 'self', '', days), weightRole: guest ? 'self' : this.data.weightRole});
    if (guest) return;
    try {
      const result = await api<TrendResponse>(`/trends/?days=${days}&scope=both`);
      if (serial !== this.data.serial) return;
      const people = result.people.map((person) => ({
        ...person,
        label: person.role === 'self' ? '我' : person.name || '饭搭子',
        weights: person.weights ?? (person.role === 'self' ? result.weights : []),
        kcal_goal: person.kcal_goal ?? (person.role === 'self' ? result.kcal_goal ?? null : null),
        weight_goal: person.weight_goal ?? null,
      }));
      this.setData({
        people, intake: intakeChart(people, nutrientLabels[this.data.metricIndex]),
        rangeStart: result.start, chartStart: result.start.slice(5), chartEnd: result.end.slice(5),
        ...weightView(people, this.data.weightRole, result.start, days),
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
    this.setData({metricIndex, intake: intakeChart(this.data.people, metric)});
  },
  openDay(event: WechatMiniprogram.TouchEvent) { showDay(String(event.currentTarget.dataset.day)); },
  pickDay(event: WechatMiniprogram.PickerChange) { showDay(String(event.detail.value)); },

  changeWeightPerson(event: WechatMiniprogram.TouchEvent) {
    const role = event.currentTarget.dataset.role as Role;
    const {people, weightRole, rangeStart, rangeIndex, savingWeight} = this.data;
    if (savingWeight || role === weightRole || !people.some((person) => person.role === role)) return;
    this.cancelWeight();
    this.setData(weightView(people, role, rangeStart, ranges[rangeIndex].days));
  },

  async openWeight() {
    if (this.data.weightRole !== 'self' || this.data.savingWeight) return;
    if (!await requireSignIn('登录后，可以保存自己的体重曲线。')) return;
    if (this.data.guest) await this.refresh();
    if (signedIn()) this.setWeightDay(today());
  },
  pickWeightDay(event: WechatMiniprogram.PickerChange) { this.setWeightDay(String(event.detail.value)); },
  inputWeight(event: WechatMiniprogram.Input) { this.setData({kg: event.detail.value}); },
  cancelWeight() { this.setData({weightForm: false, kg: '', weightError: ''}); },

  setWeightDay(day: string) {
    if (this.data.weightRole !== 'self' || this.data.savingWeight) return;
    const entry = this.data.recent.find((weight) => weight.day === day);
    this.setData({weightDay: day, kg: entry ? String(entry.kg) : '', weightForm: true, weightError: ''});
  },

  async saveWeight() {
    if (this.data.weightRole !== 'self' || this.data.savingWeight) return;
    const {weightDay, kg} = this.data;
    if (!/^\d+(?:\.\d)?$/.test(kg) || Number(kg) < 1 || Number(kg) > 650) {
      this.setData({weightError: '请输入 1 到 650 公斤的体重，最多一位小数。'});
      return;
    }
    this.setData({savingWeight: true, weightError: ''});
    try {
      await api('/weight/', 'PUT', {day: weightDay, kg: Number(kg)});
      const now = today();
      const outsideRange = weightDay < addDays(now, -29);
      this.cancelWeight();
      if (!outsideRange && weightDay < addDays(now, -6)) this.setData({rangeIndex: 1});
      await this.refresh();
      wx.showToast({title: outsideRange ? '已存入历史' : '已保存', icon: 'success'});
    }
    catch (error) { this.setData({weightError: errorMessage(error)}); }
    finally { this.setData({savingWeight: false}); }
  },

  async deleteWeight(event: WechatMiniprogram.TouchEvent) {
    if (this.data.weightRole !== 'self' || this.data.savingWeight || !await confirm('删除这次体重？', '这条记录会从体重曲线中移除。')) return;
    if (this.data.weightRole !== 'self' || this.data.savingWeight) return;
    this.setData({savingWeight: true, weightError: ''});
    try { await api(`/weight/?day=${event.currentTarget.dataset.day}`, 'DELETE'); this.cancelWeight(); await this.refresh(); }
    catch (error) { this.setData({weightError: errorMessage(error)}); }
    finally { this.setData({savingWeight: false}); }
  },
});
