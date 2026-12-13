import { createSelector } from '@reduxjs/toolkit'
import type { RootState } from '../../store/store'
import type { ClassNames } from '../../components/shapes'

export const selectClassNameFn = createSelector(
  [(state: RootState) => state.dataset.classSet],
  (classSet): ClassNames => {
    const names = new Map((classSet?.classes ?? []).map((c) => [c.id, c.name]))
    return (id) => names.get(id) ?? `#${String(id)}`
  }
)
