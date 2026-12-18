import { privacyMessage } from './privacy';

const maxBytes = 2 * 1024 * 1024;
type PhotoSource = 'camera' | 'album';
type PhotoSettings = 'system' | 'miniProgram';

export class PhotoPermissionError extends Error {
  constructor(message: string, readonly settings: PhotoSettings) { super(message); }
}

export async function pickPhoto(source: PhotoSource): Promise<string | null> {
  try {
    return await new Promise<string | null>((resolve, reject) => wx.chooseMedia({
      count: 1, mediaType: ['image'], sourceType: [source], sizeType: ['compressed'],
      success: ({tempFiles}) => resolve(tempFiles[0]?.tempFilePath || null),
      fail: reject,
    }));
  } catch (error) {
    const failure = error as WechatMiniprogram.GeneralCallbackResult;
    const privacy = privacyMessage(failure);
    if (privacy) throw new Error(privacy);
    if (/cancel/i.test(failure.errMsg)) return null;

    const system = typeof wx.getAppAuthorizeSetting === 'function' ? wx.getAppAuthorizeSetting() : undefined;
    const status = source === 'camera' ? system?.cameraAuthorized : system?.albumAuthorized;
    if (status === 'denied') {
      const permission = source === 'camera' ? '相机' : '照片';
      throw new PhotoPermissionError(`请在手机设置里允许微信访问${permission}，再试一次。`, 'system');
    }
    if (source === 'camera' && /auth|permission|denied/i.test(failure.errMsg)) {
      const cameraAllowed = await new Promise<boolean | undefined>((resolve) => wx.getSetting({
        success: ({authSetting}) => resolve(authSetting['scope.camera']),
        fail: () => resolve(undefined),
      }));
      if (cameraAllowed === false) throw new PhotoPermissionError('请在小程序设置里打开相机权限。', 'miniProgram');
    }
    throw new Error(source === 'camera' ? '相机暂时无法打开，请重试或从相册选择。' : '相册暂时无法打开，请重试。');
  }
}

export async function compressPhoto(path: string): Promise<string> {
  const info = await new Promise<WechatMiniprogram.GetImageInfoSuccessCallbackResult>((resolve, reject) => wx.getImageInfo({
    src: path, success: resolve, fail: () => reject(new Error('无法读取照片，请重新选择。')),
  }));
  const dimensions = info.width >= info.height ? {compressedWidth: 1280} : {compressedHeight: 1280};
  const compressed = await new Promise<string>((resolve) => wx.compressImage({
    src: path, quality: 75, ...(Math.max(info.width, info.height) > 1280 ? dimensions : {}),
    success: ({tempFilePath}) => resolve(tempFilePath), fail: () => resolve(path),
  }));
  const size = await new Promise<number>((resolve, reject) => wx.getFileSystemManager().stat({
    path: compressed,
    success: ({stats}) => Array.isArray(stats) ? reject(new Error('请选择一张照片。')) : resolve(stats.size),
    fail: () => reject(new Error('无法读取照片，请重新选择。')),
  }));
  if (size > maxBytes) throw new Error('照片太大，请选择 2 MB 以内的照片。');
  return compressed;
}
