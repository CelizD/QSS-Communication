import { AccessLayout } from '../components/AccessLayout'
import { AuthForm } from '../components/AuthForm'
import { LegalLinks } from '../components/LegalLinks'

export function LoginPage() {
  return (
    <AccessLayout>
      <AuthForm headingLevel={1} />
      <LegalLinks />
    </AccessLayout>
  )
}
