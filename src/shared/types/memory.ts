export interface MemoryDraft {
  routeId: string | null
  note: string
  /** Unix 毫秒，按本地日期展示。 */
  capturedAt: number
}

export interface Memory extends MemoryDraft {
  id: string
  gameId: string
  imagePath: string
}

export interface MemoryAPI {
  list(gameId: string): Promise<Memory[]>
  create(gameId: string, draft: MemoryDraft, image: Uint8Array): Promise<Memory>
  update(gameId: string, id: string, draft: MemoryDraft, image?: Uint8Array): Promise<Memory>
  remove(gameId: string, id: string): Promise<void>
  onCapture(callback: (gameId: string) => void): () => void
}
