import { api, errorMessage, loginLabel, requireSignIn, signedIn } from '../../utils/api';
import { confirm, today } from '../../utils/format';
import { showDay } from '../../utils/navigation';
import { privacyMessage } from '../../utils/privacy';
import { Profile } from '../../utils/types';

Page({
  data: {
    profile: null as Profile | null, guest: true, busy: false, error: '',
    inviteCode: '', joinCode: '', loginLabel, copyStatus: '' as '' | 'copied',
    copying: false, copyError: '',
    showInviteInput: false, focusInviteInput: false,
  },

  onShow() { void this.load(); },

  async run(operation: () => Promise<void>) {
    if (this.data.busy) return;
    this.setData({busy: true, error: ''});
    try { await operation(); }
    catch (error) {
      if (!signedIn()) this.setData({guest: true, profile: null, inviteCode: '', joinCode: '', copyStatus: ''});
      else this.setData({error: errorMessage(error)});
    } finally { this.setData({busy: false}); }
  },

  async load() {
    this.setData({guest: !signedIn()});
    if (!signedIn()) { this.setData({profile: null, inviteCode: '', joinCode: '', copyStatus: ''}); return; }
    await this.run(async () => { await this.refreshProfile(); });
  },

  async refreshProfile() {
    const profile = await api<Profile>('/me/');
    this.setData({profile, guest: false, ...(profile.partner ? {inviteCode: '', joinCode: '', copyStatus: '' as const} : {})});
  },

  async login() {
    if (await requireSignIn('登录后，可以和饭搭子共享饮食记录。')) await this.load();
  },

  inputCode(event: WechatMiniprogram.Input) { this.setData({joinCode: event.detail.value.trim().toUpperCase()}); },

  newInvite() {
    return this.run(async () => {
      const result = await api<{code: string}>('/pair/invite/', 'POST');
      this.setData({inviteCode: result.code, copyStatus: '', copyError: '', showInviteInput: false, focusInviteInput: false});
    });
  },

  async copyInvite() {
    const code = this.data.inviteCode;
    if (!code || this.data.copying) return;
    this.setData({copying: true, copyStatus: '', copyError: ''});
    try {
      if (typeof wx.setClipboardData !== 'function') throw new Error('当前微信版本无法写入剪贴板。');
      await new Promise<void>((resolve, reject) => wx.setClipboardData({
        data: code,
        success: () => resolve(),
        fail: (error) => reject(new Error(privacyMessage(error) ?? '微信暂时无法写入剪贴板。')),
      }));
      if (this.data.inviteCode === code) this.setData({copyStatus: 'copied', showInviteInput: false, focusInviteInput: false});
    } catch (error) {
      if (this.data.inviteCode === code) {
        this.setData({copyError: errorMessage(error)});
        this.selectInvite();
      }
    } finally {
      this.setData({copying: false});
    }
  },

  selectInvite() {
    if (!this.data.inviteCode) return;
    this.setData({showInviteInput: true, focusInviteInput: false}, () => {
      this.setData({focusInviteInput: true});
    });
  },

  keepInviteCode() { return this.data.inviteCode; },

  blurInvite() { this.setData({focusInviteInput: false}); },

  join() {
    const code = this.data.joinCode;
    if (code.length !== 10) return;
    return this.run(async () => { await api('/pair/', 'POST', {code}); await this.refreshProfile(); });
  },

  async unlink() {
    if (!await confirm('解除饭搭子绑定？', '解除后，双方将停止共享饮食、体重和目标。')) return;
    await this.run(async () => { await api('/pair/', 'DELETE'); await this.refreshProfile(); });
  },

  together() { showDay(today()); },
});
