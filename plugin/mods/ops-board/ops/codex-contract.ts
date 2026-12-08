export const MAX_CODEX_PROMPT_LENGTH = 8192

export type CodexSessionView = {
  id: string
  title: string
  status: 'starting' | 'ready' | 'running' | 'failed'
  detail: string
  output: string
}
