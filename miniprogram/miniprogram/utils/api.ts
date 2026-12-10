import { apiBase, devDemo } from '../config';

const tokenKey = 'mealmate:session';
const demoKey = 'mealmate:demo';
const deletedKey = 'mealmate:account-deleted';
let loginPending: Promise<string> | undefined;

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

function session(): Promise<string> {
  if (accountDeleted()) return Promise.reject(new Error('账号数据已删除。'));
  const stored = wx.getStorageSync(tokenKey) as string | undefined;
  if (stored) return Promise.resolve(stored);
  if (!loginPending) {
    loginPending = loginCode().then((code) => request<{token: string}>('/auth/login/', 'POST', {code}))
      .then(({token}) => { wx.setStorageSync(tokenKey, token); return token; })
      .finally(() => { loginPending = undefined; });
  }
  return loginPending;
}

async function withSession<T>(operation: (token: string) => Promise<T>): Promise<T> {
  const token = await session();
  try {
    return await operation(token);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
    if (wx.getStorageSync(tokenKey) === token) clearSession();
    return operation(await session());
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

export function clearSession() { wx.removeStorageSync(tokenKey); }

export function accountDeleted(): boolean { return wx.getStorageSync(deletedKey) === true; }
export function finishAccountDeletion() { wx.setStorageSync(deletedKey, true); clearSession(); }
export function enableLogin() { wx.removeStorageSync(deletedKey); }

export function switchDemo() {
  if (!devDemo) return;
  wx.setStorageSync(demoKey, wx.getStorageSync(demoKey) === 'demo-b' ? 'demo-a' : 'demo-b');
  clearSession();
  enableLogin();
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '暂时无法完成，请稍后再试。';
}
