import { devDemo } from '../../config';
import { api, clearSession, errorMessage, loginLabel, signedIn, signIn, signOut, switchDemo } from '../../utils/api';
import { confirm, nutrientLabels, selectTab, today } from '../../utils/format';
import { openPartner } from '../../utils/navigation';
import { Nutrients, Profile } from '../../utils/types';

type Field = keyof Nutrients;
const blankGoal = () => ({kcal: '', protein: '', fat: '', carbs: ''});

Page({
  data: {
    loading: false, busy: '', error: '', devDemo, loginLabel, authenticated: false,
    profile: null as Profile | null, name: '', panel: '',
    goal: blankGoal(), fields: nutrientLabels, hasGoal: false,
  },

  onShow() { selectTab(this, 2); void this.refresh(); },

  async refresh() {
    const authenticated = signedIn();
    this.setData({authenticated, loading: authenticated, error: '', profile: null, name: '', panel: '', goal: blankGoal(), hasGoal: false});
    if (!authenticated) return;
    try {
      const profile = await api<Profile>('/me/');
      this.setData({profile, name: profile.name});
    } catch (error) { this.setData({authenticated: signedIn(), error: errorMessage(error)}); }
    finally { this.setData({loading: false}); }
  },

  inputName(event: WechatMiniprogram.Input) { this.setData({name: event.detail.value}); },
  inputGoal(event: WechatMiniprogram.Input) {
    const key = event.currentTarget.dataset.field as Field;
    this.setData({[`goal.${key}`]: event.detail.value});
  },

  async run(label: string, operation: () => Promise<void>) {
    if (this.data.busy || this.data.loading) return;
    this.setData({busy: label, error: ''});
    try { await operation(); }
    catch (error) {
      if (!signedIn()) this.setData({authenticated: false, profile: null, panel: '', name: '', goal: blankGoal(), hasGoal: false});
      this.setData({error: errorMessage(error)});
    }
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

  login() {
    return this.run('登录', async () => { await signIn(); await this.refresh(); });
  },

  logout() {
    return this.run('退出登录', async () => {
      const pending = signOut();
      await this.refresh();
      await pending;
    });
  },

  partner() { return openPartner(); },

  togglePanel(event: WechatMiniprogram.TouchEvent) {
    if (this.data.busy || !this.data.profile) return;
    const panel = String(event.currentTarget.dataset.panel);
    if (this.data.panel === panel) { this.setData({panel: '', error: ''}); return; }
    if (panel !== 'goal') { this.setData({panel, error: ''}); return; }
    return this.run('读取营养目标', async () => {
      const result = await api<{goal: Nutrients | null}>('/me/goals/');
      const goal = blankGoal();
      for (const {key} of nutrientLabels) goal[key] = result.goal?.[key] ? String(result.goal[key]) : '';
      this.setData({panel, goal, hasGoal: Boolean(result.goal)});
    });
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
    if (!await confirm('删除账号数据？', '这会永久删除你的饮食记录、体重和目标，并解除饭搭子绑定。')) return;
    await this.run('删除账号', async () => {
      await api('/me/', 'DELETE');
      clearSession();
      await this.refresh();
      wx.showToast({title: '账号数据已删除', icon: 'none'});
    });
  },

  changeDemo() {
    return this.run('切换体验账号', async () => {
      await signOut();
      switchDemo();
      await signIn();
      await this.refresh();
    });
  },
});
