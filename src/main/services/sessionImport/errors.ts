import { UserError } from '../../utils/errors'

type ImportReason = 'invalid_json' | 'invalid_root' | 'unknown_format' | 'unsupported_version'

export class ImportFormatError extends UserError {
  constructor(readonly reason: ImportReason, message: string) {
    super(message)
  }
}
