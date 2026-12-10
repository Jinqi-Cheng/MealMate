Component({
  data: {
    selected: 0,
    items: [
      {text: '今日', path: '/pages/today/index', icon: 'today'},
      {text: '记录', path: '/pages/record/index', icon: 'record'},
      {text: '趋势', path: '/pages/trends/index', icon: 'trends'},
    ],
  },
  methods: {
    choose(event: WechatMiniprogram.TouchEvent) {
      const index = Number(event.currentTarget.dataset.index);
      if (index !== this.data.selected) wx.switchTab({url: this.data.items[index].path});
    },
  },
});
