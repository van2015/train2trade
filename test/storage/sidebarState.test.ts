import { beforeEach, describe, expect, it } from 'vitest'
import {
  loadOpenSection,
  loadSidebarCollapsed,
  saveOpenSection,
  saveSidebarCollapsed,
} from '@/storage/sidebarState'
import { MemoryStorage } from '../support/memoryStorage'

let storage: MemoryStorage

beforeEach(() => {
  storage = new MemoryStorage()
})

describe('sidebarState', () => {
  it('guarda y carga la sección abierta', () => {
    expect(loadOpenSection(storage)).toBeNull()

    saveOpenSection(storage, 'experimentos')

    expect(loadOpenSection(storage)).toBe('experimentos')
  })

  it('guardar null borra la clave', () => {
    saveOpenSection(storage, 'resultados')
    saveOpenSection(storage, null)

    expect(loadOpenSection(storage)).toBeNull()
  })

  it('sin storage no hay preferencia y guardar es no-op', () => {
    expect(loadOpenSection(null)).toBeNull()
    expect(() => saveOpenSection(null, 'datos')).not.toThrow()
  })

  it('un storage que lanza no rompe la UI', () => {
    const broken = {
      getItem() {
        throw new Error('denegado')
      },
      setItem() {
        throw new Error('cuota')
      },
      removeItem() {
        throw new Error('denegado')
      },
    } as unknown as Storage

    expect(loadOpenSection(broken)).toBeNull()
    expect(() => saveOpenSection(broken, 'datos')).not.toThrow()
    expect(() => saveOpenSection(broken, null)).not.toThrow()
  })

  it('un valor no normalizado se devuelve tal cual (lo normaliza App)', () => {
    storage.setItem('ui:sidebar-section', 'invented')

    expect(loadOpenSection(storage)).toBe('invented')
  })

  it('guarda y carga el colapso del sidebar (ausente = expandido)', () => {
    expect(loadSidebarCollapsed(storage)).toBe(false)

    saveSidebarCollapsed(storage, true)
    expect(loadSidebarCollapsed(storage)).toBe(true)

    saveSidebarCollapsed(storage, false)
    expect(loadSidebarCollapsed(storage)).toBe(false)
    expect(storage.getItem('ui:sidebar-collapsed')).toBe('0')
  })

  it('sin storage ni con storage roto el colapso degrada a expandido', () => {
    expect(loadSidebarCollapsed(null)).toBe(false)
    expect(() => saveSidebarCollapsed(null, true)).not.toThrow()

    const broken = {
      getItem() {
        throw new Error('denegado')
      },
      setItem() {
        throw new Error('cuota')
      },
      removeItem() {
        throw new Error('denegado')
      },
    } as unknown as Storage

    expect(loadSidebarCollapsed(broken)).toBe(false)
    expect(() => saveSidebarCollapsed(broken, true)).not.toThrow()
  })
})
