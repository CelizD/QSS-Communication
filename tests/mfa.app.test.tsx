// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const a = vi.hoisted(() => ({ getMfaState: vi.fn(), loadContext: vi.fn(), workCheckIn: vi.fn() }))
vi.mock('../src/lib/api', () => ({ MFA_REQUIRED_EVENT: 'qssc:mfa-required', listMyInvitations: async () => [], acceptMyInvitation: async () => {}, ...a }))
vi.mock('../src/lib/supabase', () => ({ supabase: {}, isSupabaseConfigured: true }))
vi.mock('../src/lib/auth', () => ({ AuthProvider: ({ children }: { children: unknown }) => <>{children as never}</>, useAuth: () => ({ session: { user: { id: 'u1' } }, loading: false }) }))
vi.mock('../src/components/MfaPanel', () => ({ MfaGate: ({ onDone }: { onDone: () => void }) => <button onClick={onDone}>PANTALLA-2FA</button> }))
vi.mock('../src/pages/PanelPage', () => ({ PanelPage: ({ workspaceLink }: { workspaceLink?: React.ReactNode }) => <><p>PANEL</p>{workspaceLink}</> }))
vi.mock('../src/pages/PortalPage', () => ({ PortalPage: ({ workspaceLink }: { workspaceLink?: React.ReactNode }) => <><p>PORTAL</p>{workspaceLink}</> }))
vi.mock('../src/pages/OnboardingPage', () => ({ OnboardingPage: () => <p>ONBOARDING</p> }))
import { App } from '../src/App'
import { getQueue, resetQueueForTests } from '../src/lib/workActions'

const ctx = { tenants: [{ role: 'admin', tenant: { id: 't1', name: 'T' } }], externals: [] }
const ok = { ok: true, required: false, enrolled: false, aal: 'aal1' }
const blocked = { ok: false, required: true, enrolled: true, aal: 'aal1' }
const renderApp = () => render(<MemoryRouter><App /></MemoryRouter>)
beforeEach(() => { resetQueueForTests(); a.loadContext.mockResolvedValue(ctx) })
afterEach(() => { cleanup(); Object.values(a).forEach((f) => f.mockReset()) })

describe('app y verificación en dos pasos', () => {
  it('si el servidor dice que está bien, entra al panel', async () => {
    a.getMfaState.mockResolvedValue(ok)
    renderApp()
    expect(await screen.findByText('PANEL')).toBeTruthy()
  })
  it('permite cambiar de panel cuando la cuenta tiene ambos roles', async () => {
    a.getMfaState.mockResolvedValue(ok)
    a.loadContext.mockResolvedValue({ ...ctx, externals: [{ id: 'm1' }] })
    renderApp()
    await screen.findByText('PANEL')
    fireEvent.click(screen.getByRole('link', { name: 'Ir al portal de proveedores' }))
    await screen.findByText('PORTAL')
    fireEvent.click(screen.getByRole('link', { name: 'Ir al panel de empresa' }))
    expect(await screen.findByText('PANEL')).toBeTruthy()
  })
  it('reenvía trabajos al recuperar conexión desde el panel general', async () => {
    a.getMfaState.mockResolvedValue(ok)
    renderApp()
    await screen.findByText('PANEL')
    await getQueue().enqueue({ userId: 'u1', tenantId: 't1', companyId: 'c1', workId: 'w1', kind: 'check_in', at: '2026-01-01T00:00:00Z', pos: null })
    act(() => { window.dispatchEvent(new Event('online')) })
    await waitFor(() => expect(a.workCheckIn).toHaveBeenCalledWith('w1', null, '2026-01-01T00:00:00Z'))
  })
  it('si falta verificar, muestra la pantalla del código y NO carga las empresas', async () => {
    a.getMfaState.mockResolvedValue(blocked)
    renderApp()
    expect(await screen.findByText('PANTALLA-2FA')).toBeTruthy()
    expect(a.loadContext).not.toHaveBeenCalled()
    expect(screen.queryByText('PANEL')).toBeNull()
    expect(screen.queryByText('ONBOARDING')).toBeNull()
  })
  it('al verificar, vuelve a consultar y entra', async () => {
    a.getMfaState.mockResolvedValueOnce(blocked).mockResolvedValue(ok)
    renderApp()
    fireEvent.click(await screen.findByText('PANTALLA-2FA'))
    expect(await screen.findByText('PANEL')).toBeTruthy()
    expect(a.getMfaState).toHaveBeenCalledTimes(2)
  })
  it('si no se puede consultar el estado (migración pendiente), no bloquea la app', async () => {
    a.getMfaState.mockRejectedValue(new Error('function my_mfa_state does not exist'))
    renderApp()
    expect(await screen.findByText('PANEL')).toBeTruthy()
  })
  it('si falla por red o servidor (fail-closed), bloquea el acceso y permite reintentar', async () => {
    a.getMfaState.mockRejectedValueOnce(new Error('Failed to fetch')).mockResolvedValueOnce(ok)
    renderApp()
    expect(await screen.findByText('Failed to fetch')).toBeTruthy()
    expect(screen.queryByText('PANEL')).toBeNull()
    expect(a.loadContext).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Reintentar'))
    expect(await screen.findByText('PANEL')).toBeTruthy()
  })
  it('protege también /operador con la pantalla 2FA cuando falta verificar', async () => {
    a.getMfaState.mockResolvedValue(blocked)
    render(<MemoryRouter initialEntries={['/operador']}><App /></MemoryRouter>)
    expect(await screen.findByText('PANTALLA-2FA')).toBeTruthy()
  })
  it('si el servidor pide el código a mitad de sesión, aparece la pantalla', async () => {
    a.getMfaState.mockResolvedValueOnce(ok).mockResolvedValue(blocked)
    renderApp()
    await screen.findByText('PANEL')
    act(() => { window.dispatchEvent(new Event('qssc:mfa-required')) })
    expect(await screen.findByText('PANTALLA-2FA')).toBeTruthy()
    await waitFor(() => expect(a.getMfaState).toHaveBeenCalledTimes(2))
  })
})
