import DashboardShell from '@/components/shared/DashboardShell'
import { requireAdminPage } from '@/lib/admin-page'
import AdminVideoReports from '@/screens/AdminVideoReports'

export default async function AdminVideoReportsPage() {
  await requireAdminPage()
  return <DashboardShell mode="admin"><AdminVideoReports /></DashboardShell>
}
