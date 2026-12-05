import { describe, expect, it } from 'bun:test'
import { APP_NAME } from './config'

describe('configuración de la web', () => {
  it('define el nombre de la aplicación', () => {
    expect(APP_NAME).toBe('PC Builder')
  })
})
