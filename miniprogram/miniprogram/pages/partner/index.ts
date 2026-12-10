import { api, errorMessage, loginLabel, requireSignIn, signedIn } from '../../utils/api';
import { confirm, today } from '../../utils/format';
import { showDay } from '../../utils/navigation';
import { Profile } from '../../utils/types';

Page({
  data: {
    profile: null as Profile | null, guest: true, busy: false, error: '',
    inviteCode: '', joinCode: '', loginLabel, copyStatus: '' as '' | 'copied' | 'manual',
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
      this.setData({inviteCode: result.code, copyStatus: '', showInviteInput: false, focusInviteInput: false});
    });
  },

  copyInvite() {
    const code = this.data.inviteCode;
    if (!code) return;
    if (typeof wx.setClipboardData !== 'function') {
      this.setData({copyStatus: 'manual'});
      this.selectInvite();
      return;
    }
    wx.setClipboardData({
      data: code,
      success: () => { if (this.data.inviteCode === code) this.setData({copyStatus: 'copied'}); },
      fail: () => {
        if (this.data.inviteCode !== code) return;
        this.setData({copyStatus: 'manual'});
        this.selectInvite();
      },
    });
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
    if (!await confirm('解除饭搭子绑定？', '解除后，双方会立即失去查看对方饮食记录的权限。')) return;
    await this.run(async () => { await api('/pair/', 'DELETE'); await this.refreshProfile(); });
  },

  together() { showDay(today()); },
});
