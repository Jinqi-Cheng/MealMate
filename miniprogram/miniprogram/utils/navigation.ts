import { Scope } from './types';

let selectedDay: {day: string; scope: Scope} | undefined;

export function showDay(day: string, scope: Scope) {
  selectedDay = {day, scope};
  wx.switchTab({url: '/pages/today/index'});
}

export function takeDay() {
  const day = selectedDay;
  selectedDay = undefined;
  return day;
}
