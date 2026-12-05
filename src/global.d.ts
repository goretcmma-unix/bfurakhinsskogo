/// <reference types="vite/client" />

export interface DirectorAuthHeaders {
  'X-Device-ID': string;
  'X-Session-Token': string;
}

export interface DirectorAuthInitResult {
  ok: boolean;
  status: 'DEVICE_VERIFIED' | 'DEVICE_DENIED' | 'ERROR';
  deviceId?: string;
  deviceName?: string;
  pin?: string;
  error?: string;
}

export interface DirectorAuthVerifyResult {
  ok: boolean;
  error?: string;
}

export {}

declare global {
  interface Window {
    api?: {
      openFile: () => Promise<string | null>
      saveFile: (defaultPath: string) => Promise<string | null>
      openExternal: (url: string) => Promise<void>
      sberSync: () => Promise<any>
      sberSyncToDb: () => Promise<any>
      sberSyncNow: () => Promise<any>
      sberSyncStatus: () => Promise<any>
      sberSyncJournal: (limit?: number) => Promise<any>
      gpuStatus: () => Promise<Record<string, string> | null>

      authAutoInit: () => Promise<DirectorAuthInitResult>
      authAutoVerify: (pin: string) => Promise<DirectorAuthVerifyResult>
      authGetHeaders: () => Promise<DirectorAuthHeaders | null>
      authGetDeviceId: () => Promise<string | null>

      platform: string
    }
  }
}
