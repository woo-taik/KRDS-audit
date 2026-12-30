import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/test/**', 'src/**/*.d.ts'],
      thresholds: { statements: 90, branches: 84, functions: 92, lines: 92 },
      reporter: ['text-summary', 'json-summary', 'html'],
    },
    // Chromium 컨텍스트가 동시에 종료될 때 공유 러너의 자원 경합을 줄인다.
    maxWorkers: 3,
    hookTimeout: 30_000,
  },
})
