import type { KeyerSetsHook } from '@ham2k/extension-sdk'
import preset from '../assets/ARRL160.h2kset.json'

export const keyerSets: KeyerSetsHook = {
  async getSets() {
    const { name, messages, labels } = preset
    return [{ kind: 'cw', id: 'arrl-160-cw', name, messages, labels }]
  },
}
