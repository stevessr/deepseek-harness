/** Interactive terminal namespace dictionaries. */

/** Dictionary namespace owned by this plugin. */
export const NS = 'terminal'

/** Simplified Chinese dictionary. */
export const zh = {
  label: '终端',
  open: '打开终端',
  close: '关闭终端',
  title: '交互式终端',
  opening: '正在启动…',
  ready: '就绪',
  error: '连接失败',
  input: '终端输入',
  hint: '支持完整终端控制序列',
  interrupt: '中断当前命令',
} as const

/** English dictionary. */
export const en: Record<TerminalKey, string> = {
  label: 'Terminal',
  open: 'Open terminal',
  close: 'Close terminal',
  title: 'Interactive terminal',
  opening: 'Starting…',
  ready: 'Ready',
  error: 'Connection failed',
  input: 'Terminal input',
  hint: 'Full terminal control sequences supported',
  interrupt: 'Interrupt the current command',
}

/** Key domain of the terminal namespace. */
export type TerminalKey = keyof typeof zh
