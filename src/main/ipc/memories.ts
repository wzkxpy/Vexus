import type { MemoryService } from '../database/memory.service'
import { handle } from './handler'

export function registerMemoryIPC(memories: MemoryService) {
  handle('memory:list', (_, gameId) => memories.list(gameId))
  handle('memory:create', (_, gameId, draft, image) =>
    memories.save(gameId, null, draft, image))
  handle('memory:update', (_, gameId, id, draft, image) =>
    memories.save(gameId, id, draft, image))
  handle('memory:remove', (_, gameId, id) => memories.remove(gameId, id))
}
