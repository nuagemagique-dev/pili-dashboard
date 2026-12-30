import { onScopeDispose, shallowRef, watchEffect } from 'vue'
import { csv, saveFile, type Period } from '@/lib/numbers'
import { slug } from '@/lib/session'

/** What the "Export" button saves: the figures of the tab on screen, null while it has none. */
export const exporting = shallowRef<(() => void) | null>(null)

/** Gives the button the rows of this tab, as long as it is on screen. */
export const useExport = (
  name: string,
  period: () => Period,
  rows: () => (string | number | null)[][] | null,
): void => {
  watchEffect(() => {
    const content = rows()
    const { from, to } = period()
    exporting.value =
      content === null
        ? null
        : () => saveFile(`${slug.value}-${name}-${from}-${to}.csv`, csv(content))
  })
  onScopeDispose(() => {
    exporting.value = null
  })
}
