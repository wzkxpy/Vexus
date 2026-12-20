import type { ExternalScoreKey, Game, GamePatch } from '@/shared/types'
import { computeTitleSplit } from '@/shared/utils/title'

export const editTitles = {
  exePath: '游戏路径',
  description: '游戏简介',
  basicInfo: '基础信息',
  externalScore: '网站评分',
  personalScore: '我的评分',
  tags: '标签',
  staff: '制作人员'
}

export type GameEditType = keyof typeof editTitles

export function getGameEditType(modal: string | null) {
  return (Object.keys(editTitles) as GameEditType[]).find(key => modal === 'edit-' + key)
}

type ScoreInput = string | number | undefined

interface GameEditForm extends Pick<Game, 'exePath' | 'description' | 'tags' | 'basicInfo' | 'staff'> {
  originalTitle: string
  localizedTitle: string
  series: string
  externalScore: Partial<Record<ExternalScoreKey, ScoreInput>>
  personalScore: ScoreInput
}

export function createGameEditForm(game?: Game): GameEditForm {
  return {
    exePath: game?.exePath,
    description: game?.description,
    tags: game?.tags?.slice(),
    basicInfo: { ...game?.basicInfo },
    staff: { ...game?.staff },
    originalTitle: game?.originalTitle ?? '',
    localizedTitle: game?.localizedTitle ?? '',
    series: game?.series ?? '',
    externalScore: { ...game?.externalScore },
    personalScore: game?.record.personalScore ?? ''
  }
}

export class GameEditValidationError extends Error {}

function parseScore(value: ScoreInput, label: string, min: number, max: number) {
  const text = String(value ?? '').trim()
  if (!text) return undefined
  const score = Number(text)
  if (!Number.isFinite(score) || score < min || score > max) {
    throw new GameEditValidationError(`${label}评分应为 ${min}–${max} 的数字。`)
  }
  return score
}

// 仅提交当前面板的字段，避免未展示的表单值覆盖其他编辑。
export function buildGamePatch(type: GameEditType, form: GameEditForm, original?: Game): GamePatch {
  switch (type) {
    case 'exePath': return { exePath: form.exePath }
    case 'description': return { description: form.description }
    case 'tags': return { tags: form.tags }
    case 'staff': return { staff: form.staff }
    case 'basicInfo': {
      const originalTitle = form.originalTitle.trim()
      if (!originalTitle) throw new GameEditValidationError('游戏原名不能为空。')
      const localizedTitle = form.localizedTitle.trim() || undefined
      const patch: GamePatch = {
        basicInfo: form.basicInfo,
        originalTitle,
        localizedTitle,
        series: form.series.trim() || undefined
      }
      if (originalTitle !== original?.originalTitle || localizedTitle !== (original?.localizedTitle || undefined)) {
        patch.titleSplit = computeTitleSplit(originalTitle, localizedTitle)
      }
      return patch
    }
    case 'externalScore':
      return {
        externalScore: {
          erogame: parseScore(form.externalScore.erogame, '批评空间', 0, 100),
          bgm: parseScore(form.externalScore.bgm, 'Bangumi', 0, 10),
          vndb: parseScore(form.externalScore.vndb, 'VNDB', 0, 10)
        }
      }
    case 'personalScore':
      return { record: { personalScore: parseScore(form.personalScore, '', 1, 10) } }
  }
}
