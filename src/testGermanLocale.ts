// These fixtures assert German labels and formatting, independent of the test host.
import { beforeAll, afterAll, vi } from 'vitest'

beforeAll(() => { vi.stubGlobal('navigator', { language: 'de-DE' }) })
afterAll(() => { vi.unstubAllGlobals() })
