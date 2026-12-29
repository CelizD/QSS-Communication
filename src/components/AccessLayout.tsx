import type { ReactNode } from 'react'
import { BrandLogo } from './BrandLogo'
import './access.css'

export function AccessLayout({ children }: { children: ReactNode }) {
  return (
    <main className="access-layout">
      <div className="access-hero">
        <div className="access-hero-copy">
          <p className="access-hero-title">Tu equipo y tus proveedores, en un solo lugar.</p>
          <p>Coordina trabajos, turnos y documentos con técnicos externos.</p>
        </div>
      </div>
      <section className="access-panel">
        <div className="access-panel-inner">
          <BrandLogo height={44} className="access-logo" />
          {children}
        </div>
      </section>
    </main>
  )
}
