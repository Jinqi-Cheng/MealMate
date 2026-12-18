// The Mini Program contains public API addresses only.
export const LOCAL_DEMO = false;
const USE_LOCAL_BACKEND = true;
const LOCAL_API = 'http://127.0.0.1:8011/api/v1';
const RELEASE_API = 'https://mealmate.gumiao.com.cn/api/v1';

export const usesLocalBackend = wx.getAccountInfoSync().miniProgram.envVersion === 'develop' && USE_LOCAL_BACKEND;
export const devDemo = usesLocalBackend && LOCAL_DEMO;
export const apiBase = usesLocalBackend ? LOCAL_API : RELEASE_API;
