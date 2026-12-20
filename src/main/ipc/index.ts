import type { BrowserWindow } from 'electron'
import type { GameService } from '../database/game.service'
import type { MemoryService } from '../database/memory.service'
import type { RouteService } from '../database/route.service'
import type { SessionService } from '../database/session.service'
import type { BackupService } from '../services/backup'
import type { PlayDock } from '../services/playDock'
import type { RouteTreeService } from '../services/routeTree'
import type { SessionImportService } from '../services/sessionImport'
import type { VoiceActorAliasService } from '../services/voiceActorAlias'
import { registerBackupIPC } from './backup'
import { registerCommunityIPC } from './community'
import { registerGameIPC } from './games'
import { registerMemoryIPC } from './memories'
import { registerProviderIPC } from './providers'
import { registerRouteIPC } from './routes'
import { registerSessionIPC } from './sessions'
import { registerSettingsIPC } from './settings'
import { registerSystemIPC } from './system'
import { registerWindowIPC } from './window'

interface IpcServices {
  gameService: GameService
  memoryService: MemoryService
  routeService: RouteService
  routeTreeService: RouteTreeService
  sessionService: SessionService
  sessionImportService: SessionImportService
  backupService: BackupService
  voiceActorAliasService: VoiceActorAliasService
}

export function registerIPC(win: BrowserWindow, dock: PlayDock, services: IpcServices) {
  registerWindowIPC(win, dock)
  registerSystemIPC()
  registerGameIPC(services.gameService)
  registerMemoryIPC(services.memoryService)
  registerSessionIPC(services.sessionService, services.sessionImportService)
  registerRouteIPC(services.gameService, services.routeService, services.routeTreeService)
  registerCommunityIPC(services.gameService)
  registerProviderIPC(services.gameService)
  registerSettingsIPC(services.voiceActorAliasService)
  registerBackupIPC(services.backupService)
}
