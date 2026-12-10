import { devDemo } from '../../config';
import { api, errorMessage, finishAccountDeletion, switchDemo } from '../../utils/api';
import { confirm, nutrientLabels, today } from '../../utils/format';
import { Nutrients, Profile } from '../../utils/types';

type Field = keyof Nutrients;
const blankGoal = () => ({kcal: '', protein: '', fat: '', carbs: ''});

Page({
  data: {
    loading: true, busy: '', error: '', devDemo,
    profile: null as Profile | null, name: '', inviteCode: '', joinCode: '',
    goal: blankGoal(), fields: nutrientLabels, hasGoal: false,
  },

  onLoad() { void this.refresh(); },

  async refresh() {
    this.setData({loading: true, error: '', inviteCode: ''});
    try {
      const [profile, result] = await Promise.all([api<Profile>('/me/'), api<{goal: Nutrients | null}>('/me/goals/')]);
      const goal = blankGoal();
      for (const {key} of nutrientLabels) goal[key] = result.goal?.[key] ? String(result.goal[key]) : '';
      this.setData({profile, name: profile.name, goal, hasGoal: Boolean(result.goal), joinCode: ''});
    } catch (error) { this.setData({profile: null, error: errorMessage(error)}); }
    finally { this.setData({loading: false}); }
  },

  inputName(event: WechatMiniprogram.Input) { this.setData({name: event.detail.value}); },
  inputCode(event: WechatMiniprogram.Input) { this.setData({joinCode: event.detail.value.trim().toUpperCase()}); },
  inputGoal(event: WechatMiniprogram.Input) {
    const key = event.currentTarget.dataset.field as Field;
    this.setData({[`goal.${key}`]: event.detail.value});
  },

  async run(label: string, operation: () => Promise<void>) {
    if (this.data.busy || this.data.loading) return;
    this.setData({busy: label, error: ''});
    try { await operation(); }
    catch (error) { this.setData({error: errorMessage(error)}); }
    finally { this.setData({busy: ''}); }
  },

  saveName() {
    return this.run('保存昵称', async () => {
      const name = this.data.name.trim();
      if (!name) throw new Error('请填一个昵称。');
      const profile = await api<Profile>('/me/', 'PUT', {name});
      this.setData({profile, name: profile.name});
      wx.showToast({title: '昵称已保存', icon: 'success'});
    });
  },

  newInvite() {
    return this.run('生成邀请码', async () => {
      const result = await api<{code: string}>('/pair/invite/', 'POST');
      this.setData({inviteCode: result.code});
    });
  },

  copyInvite() { if (this.data.inviteCode) wx.setClipboardData({data: this.data.inviteCode}); },

  async join() {
    const code = this.data.joinCode;
    if (code.length !== 10 || !await confirm('接受饭搭子邀请？', '绑定后，双方能查看绑定期间记录的餐食。')) return;
    await this.run('绑定饭搭子', async () => { await api('/pair/', 'POST', {code}); await this.refresh(); });
  },

  async unlink() {
    if (!await confirm('解除饭搭子绑定？', '解除后，双方会立即失去查看对方餐食的权限。')) return;
    await this.run('解除绑定', async () => { await api('/pair/', 'DELETE'); await this.refresh(); });
  },

  saveGoal() {
    return this.run('保存目标', async () => {
      const goal = {} as Nutrients;
      for (const {key, label} of nutrientLabels) {
        const input = this.data.goal[key].trim();
        const amount = Number(input);
        if ((input && !/^\d+(?:\.\d)?$/.test(input)) || amount > (key === 'kcal' ? 50000 : 10000)) {
          throw new Error(`请检查${label}目标，最多保留一位小数。`);
        }
        goal[key] = amount;
      }
      if (!Object.values(goal).some((value) => value > 0)) throw new Error('请至少填写一项目标。');
      await api('/me/goals/', 'PUT', goal);
      this.setData({hasGoal: true});
      wx.showToast({title: '目标已保存', icon: 'success'});
    });
  },

  clearGoal() {
    return this.run('清除目标', async () => { await api('/me/goals/', 'DELETE'); this.setData({goal: blankGoal(), hasGoal: false}); });
  },

  exportData() {
    return this.run('导出数据', async () => {
      const data = await api<unknown>('/me/export/');
      const filename = `MealMate-${today()}.json`;
      const path = `${wx.env.USER_DATA_PATH}/${filename}`;
      const files = wx.getFileSystemManager();
      await new Promise<void>((resolve, reject) => files.writeFile({
        filePath: path, data: JSON.stringify(data, null, 2), encoding: 'utf8',
        success: () => resolve(), fail: () => reject(new Error('无法生成导出文件，请检查设备存储空间。')),
      }));
      try {
        await new Promise<void>((resolve, reject) => wx.shareFileMessage({
          filePath: path, fileName: filename, success: () => resolve(),
          fail: ({errMsg}) => errMsg.includes('cancel') ? resolve() : reject(new Error('无法打开文件分享，请在微信真机重试。')),
        }));
      } finally { files.unlink({filePath: path}); }
    });
  },

  async deleteAccount() {
    if (!await confirm('删除账号数据？', '这会永久删除你的餐食、体重和目标，并解除饭搭子绑定。')) return;
    await this.run('删除账号', async () => {
      await api('/me/', 'DELETE');
      finishAccountDeletion();
      wx.reLaunch({url: '/pages/today/index'});
    });
  },

  changeDemo() { switchDemo(); wx.reLaunch({url: '/pages/today/index'}); },
});
