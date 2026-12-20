import { app, shell } from 'electron'
import { isAppTheme } from '@/shared/types'
import { getSettings, getSetting, setSetting } from '../settings'
import { setAutoLaunch } from '../services/autoLaunch'
import { setScreenshotHotkey } from '../services/screenshot'
import type { VoiceActorAliasService } from '../services/voiceActorAlias'
import { UserError } from '../utils/errors'
import { handle } from './handler'

const REPOSITORY_URL = 'https://github.com/wzkxpy/Vexus'
const ISSUES_URL = 'https://github.com/wzkxpy/Vexus/issues'

export function registerSettingsIPC(voiceActorAliasService: VoiceActorAliasService) {
  handle('getSettings', () => getSettings())
  handle('getSetting', (_, key) => getSetting(key))
  handle('setSetting', (_, ...[key, value]) => {
    if (key === 'screenshotHotkey') return setScreenshotHotkey(value)
    if (key === 'autoDockOnLaunch' && typeof value !== 'boolean') throw new UserError('无效的贴边设置')
    if (key === 'theme' && !isAppTheme(value)) {
      throw new UserError('无效的界面主题')
    }
    if (key === 'autoLaunch') {
      setAutoLaunch(Boolean(value))
      return
    }
    if (key === 'ignoreShortSessionSeconds') {
      const thresholdSeconds = Math.trunc(Number(value))
      if (!Number.isFinite(thresholdSeconds) || thresholdSeconds < 0 || thresholdSeconds > 86400) {
        throw new UserError('Invalid ignore threshold')
      }
      return setSetting(key, thresholdSeconds)
    }
    return setSetting(key, value)
  })
  handle('openVoiceActorAliasesFile', () => voiceActorAliasService.openFile())
  handle('getAppInfo', () => ({
    version: app.getVersion(),
    repositoryUrl: REPOSITORY_URL,
    issuesUrl: ISSUES_URL
  }))
  handle('openRepository', () => shell.openExternal(REPOSITORY_URL))
  handle('openIssues', () => shell.openExternal(ISSUES_URL))
}
