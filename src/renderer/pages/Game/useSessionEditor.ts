import { computed, reactive, ref, shallowRef } from 'vue'
import { useSessionStore } from '@/renderer/stores/session.store'
import { useUIStore } from '@/renderer/stores/ui.store'
import type { Session } from '@/shared/types'
import { formatLocalDate } from '@/shared/utils'
import { buildEditedSession, sessionForm, type SessionMode } from './sessionEditorUtils'

export function useSessionEditor(gameId: () => string | undefined, defaultRouteId: () => string | null) {
  const sessionStore = useSessionStore()
  const { showError } = useUIStore()
  const target = shallowRef<{ session: Session; isNew: boolean } | null>(null)
  const editingId = computed(() => target.value?.session.id ?? null)
  const draftSession = computed(() => target.value?.isNew ? target.value.session : null)
  const savingSession = ref(false)
  const mode = ref<SessionMode>('time')
  const edit = reactive(sessionForm())

  function begin(session: Session, isNew: boolean) {
    if (target.value || savingSession.value) return
    target.value = { session, isNew }
    Object.assign(edit, sessionForm(session))
    mode.value = isNew || (session.startedAt && session.endedAt) ? 'time' : 'duration'
  }

  function createSession() {
    const id = gameId()
    if (!id) return
    begin({
      id: crypto.randomUUID(),
      gameId: id,
      playDate: formatLocalDate(new Date()),
      duration: 0,
      startedAt: null,
      endedAt: null,
      routeId: defaultRouteId(),
      routeTag: null,
      source: 'manual'
    }, true)
  }

  function startEdit(session: Session) {
    begin(session, false)
  }

  function cancel() {
    target.value = null
  }

  function fixDuration() {
    if (edit.durationMinutes < 0) edit.durationMinutes = 0
    else if (edit.durationMinutes > 1440) edit.durationMinutes = 1440
  }

  async function save() {
    if (!target.value || savingSession.value) return
    const session = buildEditedSession(target.value.session, edit, mode.value)
    if (!session) return

    savingSession.value = true
    try {
      const result = target.value.isNew
        ? await sessionStore.addSession(session)
        : await sessionStore.updateSession(session)
      if (!result.success) {
        showError('无法保存游玩记录', result.message)
        return
      }
      cancel()
    } catch (error) {
      const message = error instanceof Error
        ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
        : '请稍后重试。'
      showError('处理游玩记录时出错', message)
    } finally {
      savingSession.value = false
    }
  }

  return {
    editingId, draftSession, savingSession, mode, edit,
    createSession, startEdit, cancel, fixDuration, save
  }
}
