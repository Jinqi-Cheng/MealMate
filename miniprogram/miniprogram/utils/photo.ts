const maxBytes = 2 * 1024 * 1024;

export function pickPhoto(source: 'camera' | 'album'): Promise<string | null> {
  return new Promise((resolve, reject) => wx.chooseMedia({
    count: 1, mediaType: ['image'], sourceType: [source], sizeType: ['compressed'],
    success: ({tempFiles}) => resolve(tempFiles[0]?.tempFilePath || null),
    fail: ({errMsg}) => {
      if (errMsg.includes('cancel')) resolve(null);
      else reject(new Error(source === 'camera' ? '无法打开相机，请检查权限或从相册选择。' : '无法读取相册，请检查权限后重试。'));
    },
  }));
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
