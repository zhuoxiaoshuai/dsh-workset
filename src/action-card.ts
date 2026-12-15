export const WORKSET_ACTION = 'open_workset'
export const WORKSET_TAB = 'workbench'

export const worksetDestinations = {
  confirm: '打开预设并确认',
  records: '打开执行记录',
  results: '查看执行结果',
  template: '打开模板保存',
} as const

export type WorksetDestination = keyof typeof worksetDestinations

export function worksetDestination(input: unknown): WorksetDestination | undefined {
  if (typeof input !== 'object' || input === null || !('destination' in input)) return undefined
  const { destination } = input
  if (typeof destination !== 'string' || !Object.hasOwn(worksetDestinations, destination)) return undefined
  return destination as WorksetDestination
}
