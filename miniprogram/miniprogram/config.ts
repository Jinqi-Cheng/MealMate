// The Mini Program contains public API addresses only.
export const LOCAL_DEMO = true;
const LOCAL_API = 'http://127.0.0.1:8011/api/v1';
const RELEASE_API = 'https://mealmate.example.com/api/v1';

export const devDemo = wx.getAccountInfoSync().miniProgram.envVersion === 'develop' && LOCAL_DEMO;
export const apiBase = devDemo ? LOCAL_API : RELEASE_API;
