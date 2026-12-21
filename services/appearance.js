export const themes = [
  { id: 'mint', name: '薄荷水波' },
  { id: 'amber', name: '琥珀风场' },
  { id: 'space', name: '深空轨道' }
]

export function savedThemeIndex() {
  const value = uni.getStorageSync('yx-theme')
  return Number.isInteger(value) && themes[value] ? value : 0
}

export function savedMotion() {
  return uni.getStorageSync('yx-motion') !== false
}
