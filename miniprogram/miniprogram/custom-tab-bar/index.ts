Component({
  data: {
    selected: 0,
    hidden: false,
    items: [
      {text: '今日', path: '/pages/today/index', icon: 'book'},
      {text: '趋势', path: '/pages/trends/index', icon: 'trends'},
      {text: '我的', path: '/pages/settings/index', icon: 'user'},
    ],
  },
  methods: {
    choose(event: WechatMiniprogram.TouchEvent) {
      const index = Number(event.currentTarget.dataset.index);
      if (index !== this.data.selected) wx.switchTab({url: this.data.items[index].path});
    },
  },
});
