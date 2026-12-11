import { shallowRef, watch } from 'vue'
import { useSettingsStore } from '../stores/settings.store'

function readChartTheme() {
  const styles = getComputedStyle(document.documentElement)
  return {
    fontFamily: styles.fontFamily,
    accent: styles.getPropertyValue('--theme-accent').trim(),
    label: styles.getPropertyValue('--theme-text-muted').trim(),
    grid: styles.getPropertyValue('--theme-border').trim()
  }
}

export function useChartTheme() {
  const settings = useSettingsStore()
  // Canvas 不解析 CSS 变量。根节点更新后重新读取颜色，保活的图表也能同步。
  const colors = shallowRef(readChartTheme())
  watch(() => settings.theme, () => { colors.value = readChartTheme() })
  return colors
}
