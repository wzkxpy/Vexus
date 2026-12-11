import type { SessionImportResult } from '@/shared/types'
import { SessionService } from "../../database/session.service";
import { parsePotatoVNSessions } from "./potato.parser";
import { parseVniteSessions } from "./vnite.parser";
import { parseVexusSessions } from "./vexus.parser";
import { SESSION_EXPORT_FORMAT } from '@/shared/sessionExport';
import { logger } from '../../logger';
import { UserError } from '../../utils/errors';
import { ImportFormatError } from './errors';

export class SessionImportService {
  constructor(private sessionService: SessionService) {}

  import(gameId: string, text: string): SessionImportResult {
    try {
      this.importRecords(gameId, text)
      return { success: true }
    } catch (error) {
      // 输入校验失败属于正常返回，避免 IPC 重复记录异常堆栈及用户粘贴的内容。
      if (!(error instanceof UserError)) throw error
      const reason = error instanceof ImportFormatError ? error.reason : 'invalid_records'
      logger.warn('session-import', 'import rejected', { gameId, reason })
      return { success: false, message: error.message }
    }
  }

  private importRecords(gameId: string, text: string) {
    const data = parseText(text);
    if (data.format === SESSION_EXPORT_FORMAT) {
      const sessions = parseVexusSessions(gameId, data);
      this.sessionService.importSessions(gameId, sessions);
      logger.info('session-import', 'imported', { gameId, source: 'vexus', count: sessions.length });
      return;
    }
    const isPotatoVN = 'PlayedTime' in data;
    const isVnite = 'timers' in data && 'dailyPlayTimes' in data;
    if (isPotatoVN === isVnite) {
      throw new ImportFormatError('unknown_format', '无法识别游玩记录，请粘贴 Vexus、vnite 或 PotatoVN 导出的时长数据。');
    }
    const source = isPotatoVN ? 'potatovn' : 'vnite';
    const sessions = isPotatoVN
      ? parsePotatoVNSessions(gameId, data)
      : parseVniteSessions(gameId, data);
    this.sessionService.importSessions(gameId, sessions);
    logger.info('session-import', 'imported', { gameId, source, count: sessions.length });
  }
}

// 转化 JSON 文本为对象
function parseText(text: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new ImportFormatError('invalid_json', '内容不是有效的 JSON，请重新复制完整的游玩记录。');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ImportFormatError('invalid_root', '请粘贴完整的游玩记录导出内容。');
  }
  return value as Record<string, unknown>;
}
