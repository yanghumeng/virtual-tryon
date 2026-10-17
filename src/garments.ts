export type Swatch = {
  name: string
  hex: string
}

export type Garment = {
  id: string
  name: string
  note: string
  url: string
  colors: Swatch[]
}

export const GARMENTS: Garment[] = [
  {
    id: 'tee',
    name: '宽松短袖',
    note: '落肩短袖',
    url: '/models/tee.glb',
    colors: [
      { name: '米白', hex: '#f3efe6' },
      { name: '墨黑', hex: '#1c1b19' },
      { name: '雾蓝', hex: '#8aa0b2' },
      { name: '砖红', hex: '#9c4034' },
      { name: '燕麦', hex: '#c6b49a' },
    ],
  },
  {
    id: 'shirt',
    name: '衬衫',
    note: '长袖衬衫',
    url: '/models/shirt.glb',
    colors: [
      { name: '白', hex: '#f7f7f5' },
      { name: '浅蓝', hex: '#c5d4e0' },
      { name: '淡粉', hex: '#e7cfcb' },
      { name: '炭灰', hex: '#4a4744' },
    ],
  },
  {
    id: 'blazer',
    name: '短西装',
    note: '敞襟外套',
    url: '/models/blazer.glb',
    colors: [
      { name: '黑', hex: '#1b1a18' },
      { name: '驼', hex: '#b08968' },
      { name: '海军', hex: '#24344a' },
      { name: '米', hex: '#e4d7c3' },
    ],
  },
  {
    id: 'trousers',
    name: '西裤',
    note: '直筒长裤',
    url: '/models/trousers.glb',
    colors: [
      { name: '黑', hex: '#1b1a18' },
      { name: '炭灰', hex: '#5c5854' },
      { name: '卡其', hex: '#c2ae8f' },
      { name: '深蓝', hex: '#2c3a52' },
    ],
  },
  {
    id: 'dress',
    name: '伞裙',
    note: '收腰连衣裙',
    url: '/models/dress.glb',
    colors: [
      { name: '黑', hex: '#161514' },
      { name: '酒红', hex: '#6e2430' },
      { name: '奶油', hex: '#f0e6d4' },
      { name: '雾绿', hex: '#6e7d72' },
    ],
  },
]

export const DISCLAIMER = '3D试穿效果仅穿搭参考'
