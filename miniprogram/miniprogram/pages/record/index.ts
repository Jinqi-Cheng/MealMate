import { api, errorMessage, upload } from '../../utils/api';
import { emptyFood, openDraft, takeSaved } from '../../utils/draft';
import { mealSlot, selectTab, today } from '../../utils/format';
import { compressPhoto, pickPhoto } from '../../utils/photo';
import { Food, Source } from '../../utils/types';

let temporaryPhoto = '';

Page({
  data: {description: '', busy: '', error: '', retryPhoto: false},

  onShow() {
    selectTab(this, 1);
    if (takeSaved()) this.setData({description: '', error: '', retryPhoto: false});
  },

  onHide() {
    temporaryPhoto = '';
    this.setData({retryPhoto: false});
  },

  edit(description: string, foods: Food[], source: Source) {
    openDraft({day: today(), slot: mealSlot(), source, description, foods: foods.length ? foods : [emptyFood()]});
  },

  changeText(event: WechatMiniprogram.Input) { this.setData({description: event.detail.value}); },

  async text() {
    const description = this.data.description.trim();
    if (this.data.busy || !description) return;
    this.setData({busy: '正在识别描述…', error: ''});
    try {
      const result = await api<{foods: Food[]}>('/recognition/text/', 'POST', {description});
      if (result.foods.length) this.edit(description, result.foods, 'text');
      else this.setData({error: '这段描述里没有识别到食物。可以补充菜名或手动填写。'});
    } catch (error) { this.setData({error: errorMessage(error)}); }
    finally { this.setData({busy: ''}); }
  },

  async photo(event: WechatMiniprogram.TouchEvent) {
    if (this.data.busy) return;
    const source = event.currentTarget.dataset.source === 'album' ? 'album' : 'camera';
    this.setData({busy: '准备照片…', error: '', retryPhoto: false});
    temporaryPhoto = '';
    try {
      const path = await pickPhoto(source);
      if (path) {
        temporaryPhoto = await compressPhoto(path);
        await this.recognizePhoto();
      }
    } catch (error) { this.setData({error: errorMessage(error)}); }
    finally { this.setData({busy: ''}); }
  },

  async retry() {
    if (this.data.busy || !temporaryPhoto) return;
    try { await this.recognizePhoto(); }
    finally { this.setData({busy: ''}); }
  },

  async recognizePhoto() {
    this.setData({busy: '正在识别这餐…', error: '', retryPhoto: false});
    try {
      const result = await upload<{foods: Food[]}>(temporaryPhoto);
      temporaryPhoto = '';
      if (result.foods.length) this.edit('', result.foods, 'photo');
      else this.setData({error: '照片里没能辨认出餐食，请重拍或改用文字。'});
    } catch (error) { this.setData({error: errorMessage(error), retryPhoto: Boolean(temporaryPhoto)}); }
  },

  manual() {
    if (!this.data.busy) this.edit(this.data.description.trim(), [], 'manual');
  },
});
