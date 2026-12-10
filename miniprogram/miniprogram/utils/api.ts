import { apiBase, devDemo } from '../config';

const tokenKey = 'mealmate:session:v2';
const demoKey = 'mealmate:demo';
let loginPending: Promise<void> | undefined;
let promptPending: Promise<boolean> | undefined;
let authRevision = 0;

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function finish<T>(status: number, payload: unknown): T {
  if (status >= 200 && status < 300) return payload as T;
  const error = payload as {message?: unknown} | null;
  const fallback = status === 413 ? '照片太大，请压缩后重试。' : '暂时无法完成，请稍后再试。';
  throw new ApiError(status, typeof error?.message === 'string' ? error.message : fallback);
}

function request<T>(path: string, method: Method, data?: WechatMiniprogram.IAnyObject, token?: string): Promise<T> {
  return new Promise((resolve, reject) => wx.request({
    url: `${apiBase}${path}`, method, data, timeout: 40000,
    header: token ? {'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json'} : {'Content-Type': 'application/json'},
    success: (result) => {
      try { resolve(finish<T>(result.statusCode, result.data)); } catch (error) { reject(error); }
    },
    fail: () => reject(new Error('连接失败，请检查网络后重试。')),
  }));
}

function loginCode(): Promise<string> {
  if (devDemo) return Promise.resolve(wx.getStorageSync(demoKey) === 'demo-b' ? 'demo-b' : 'demo-a');
  return new Promise((resolve, reject) => wx.login({
    success: ({code}) => code ? resolve(code) : reject(new Error('微信登录失败，请重试。')),
    fail: () => reject(new Error('微信登录失败，请重试。')),
  }));
}

function sessionToken(): string {
  const token = wx.getStorageSync(tokenKey);
  return typeof token === 'string' ? token : '';
}

export function signedIn(): boolean { return Boolean(sessionToken()); }
export function sessionRevision(): number { return authRevision; }

export const loginLabel = devDemo ? '体验登录' : '微信登录';

export function signIn(): Promise<void> {
  if (signedIn()) return Promise.resolve();
  if (!loginPending) {
    loginPending = loginCode().then((code) => request<{token: string}>('/auth/login/', 'POST', {code}))
      .then(({token}) => { wx.setStorageSync(tokenKey, token); authRevision += 1; })
      .finally(() => { loginPending = undefined; });
  }
  return loginPending;
}

export function requireSignIn(reason: string): Promise<boolean> {
  if (signedIn()) return Promise.resolve(true);
  if (!promptPending) {
    promptPending = new Promise<boolean>((resolve) => wx.showModal({
      title: '登录后继续', content: reason, confirmText: loginLabel, cancelText: '暂不登录',
      success: ({confirm}) => resolve(confirm), fail: () => resolve(false),
    })).then(async (confirmed) => {
      if (!confirmed) return false;
      try { await signIn(); return true; }
      catch (error) { wx.showToast({title: errorMessage(error), icon: 'none'}); return false; }
    }).finally(() => { promptPending = undefined; });
  }
  return promptPending;
}

async function withSession<T>(operation: (token: string) => Promise<T>): Promise<T> {
  const token = sessionToken();
  if (!token) throw new ApiError(401, '请先登录。');
  try {
    const result = await operation(token);
    if (sessionToken() !== token) throw new ApiError(401, '请先登录。');
    return result;
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
    if (sessionToken() === token) clearSession();
    throw new ApiError(401, '登录已过期，请重新登录。');
  }
}

export function api<T>(path: string, method: Method = 'GET', data?: WechatMiniprogram.IAnyObject): Promise<T> {
  return withSession((token) => request<T>(path, method, data, token));
}

export function upload<T>(path: string): Promise<T> {
  return withSession((token) => new Promise((resolve, reject) => wx.uploadFile({
    url: `${apiBase}/recognition/photo/`, name: 'photo', filePath: path, timeout: 40000,
    header: {Authorization: `Bearer ${token}`},
    success: (result) => {
      let body: unknown;
      try { body = JSON.parse(result.data); } catch { body = null; }
      if (result.statusCode === 200 && body === null) return reject(new Error('照片识别失败，请重试。'));
      try { resolve(finish<T>(result.statusCode, body)); } catch (error) { reject(error); }
    },
    fail: () => reject(new Error('照片上传失败，请重试或改用文字。')),
  })));
}

export function clearSession() {
  if (signedIn()) authRevision += 1;
  wx.removeStorageSync(tokenKey);
}

export async function signOut(): Promise<void> {
  const token = sessionToken();
  clearSession();
  if (!token) return;
  try { await request('/auth/logout/', 'POST', undefined, token); }
  catch (error) { if (!(error instanceof ApiError) || error.status !== 401) throw error; }
}

export function switchDemo() {
  if (!devDemo) return;
  wx.setStorageSync(demoKey, wx.getStorageSync(demoKey) === 'demo-b' ? 'demo-a' : 'demo-b');
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '暂时无法完成，请稍后再试。';
}
