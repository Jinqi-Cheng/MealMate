type WeChatFailure = WechatMiniprogram.GeneralCallbackResult & {errno?: number};

export function privacyMessage({errMsg, errno}: WeChatFailure): string | undefined {
  if (errno === 112 || /not declared.*privacy|privacy.*(?:not declared|not configured|not published)/i.test(errMsg)) {
    return '当前版本的微信隐私指引还未启用此功能。';
  }
  if (/privacy/i.test(errMsg)) return '请先同意小程序的隐私保护指引，再试一次。';
}
