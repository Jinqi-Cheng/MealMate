import { requireSignIn } from './api';
let selectedDay: string | undefined;

export function showDay(day: string) {
  selectedDay = day;
  wx.switchTab({url: '/pages/today/index'});
}

export function takeDay() {
  const day = selectedDay;
  selectedDay = undefined;
  return day;
}

export async function openTextRecord(day: string) {
  if (!await requireSignIn('登录后，可以保存你吃过的食物。')) return;
  wx.navigateTo({
    url: `/pages/record/index?day=${encodeURIComponent(day)}`,
    fail: () => wx.showToast({title: '无法打开记录页', icon: 'none'}),
  });
}

export async function openPartner() {
  if (!await requireSignIn('登录后，可以和饭搭子共享饮食记录。')) return;
  wx.navigateTo({url: '/pages/partner/index'});
}
