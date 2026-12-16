const sdk = {
  locale: 'pt-BR',
  storage: {
    get: async () => null,
    set: async () => {},
    delete: async () => {},
    listKeys: async () => []
  },
  collections: {
    insert: async () => {},
    list: async () => [],
    count: async () => 0,
    search: async () => [],
    remove: async () => {},
    clear: async () => {},
    upsert: async () => {},
    upsertMany: async () => {}
  },
  api: {
    get: async () => ({ ok: false, error: 'sdk stub' }),
    post: async () => ({ ok: false, error: 'sdk stub' }),
    put: async () => ({ ok: false, error: 'sdk stub' }),
    delete: async () => ({ ok: false, error: 'sdk stub' })
  },
  ui: {
    overlayRoot: () => null
  },
  registry: {
    registerRenderer: () => {},
    getRenderer: () => null
  },
  share: {
    open: async () => ({ shared: false }),
    close: () => {}
  },
  media: undefined as { proxyUrl?: (remoteUrl: string) => string } | undefined
}

export default sdk

export function getSDK() {
  return sdk
}

export function useExtensionVisibility(explicitIsActive?: boolean) {
  return explicitIsActive ?? true
}
