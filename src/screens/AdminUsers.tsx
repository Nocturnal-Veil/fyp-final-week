"use client"

import { useCallback, useEffect, useMemo, useState } from 'react'
import { AdminPage, ConfirmModal, Notice, cardStyle, colors, formatDate, inputStyle } from '@/screens/AdminUi'

type User = { id: string; email: string; name: string; role: 'user' | 'admin'; createdAt: string; lastSignInAt: string | null; lastActive: string; sessionCount: number; documentCount: number; active: boolean; inactive: boolean }
type Filter = 'all' | 'active' | 'inactive'

export default function AdminUsers({ initialFilter }: { initialFilter?: string }) {
  const [users, setUsers] = useState<User[] | null>(null)
  const [currentUserId, setCurrentUserId] = useState('')
  const [filter, setFilter] = useState<Filter>(initialFilter === 'inactive' || initialFilter === 'active' ? initialFilter : 'all')
  const [search, setSearch] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [pendingDelete, setPendingDelete] = useState<User[] | null>(null)
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    const response = await fetch('/api/admin/users')
    const result = await response.json()
    if (response.ok) { setUsers(result.users); setCurrentUserId(result.currentUserId) }
    else setError(result.error ?? 'Could not load users.')
  }, [])

  useEffect(() => { void load() }, [load])

  // Admins are never swept up by the inactive cleanup.
  const inactiveUsers = useMemo(() => (users ?? []).filter((user) => user.inactive && user.role !== 'admin'), [users])
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase()
    return (users ?? []).filter((user) => (filter === 'all' || (filter === 'active' ? user.active : user.inactive)) && (!term || `${user.name} ${user.email}`.toLowerCase().includes(term)))
  }, [users, filter, search])

  const changeRole = async (user: User) => {
    setBusy(user.id); setMessage(''); setError('')
    const role = user.role === 'admin' ? 'user' : 'admin'
    const response = await fetch(`/api/admin/users/${user.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role }) })
    const result = await response.json()
    setBusy('')
    if (!response.ok) { setError(result.error ?? 'Could not change the role.'); return }
    setMessage(`${user.name || user.email} is now ${role === 'admin' ? 'an admin' : 'a regular user'}.`)
    await load()
  }

  const confirmDelete = async () => {
    if (!pendingDelete) return
    setBusy('delete'); setMessage(''); setError('')
    const response = await fetch('/api/admin/users', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userIds: pendingDelete.map((user) => user.id) }) })
    const result = await response.json()
    setBusy(''); setPendingDelete(null)
    if (!response.ok) setError(result.error ?? 'Could not delete users.')
    else setMessage(`Deleted ${result.deleted.length} account${result.deleted.length === 1 ? '' : 's'} and their uploaded PDFs and reported videos.`)
    await load()
  }

  const filterButton = (value: Filter, label: string) => <button type="button" aria-pressed={filter === value} onClick={() => setFilter(value)} className="px-3 py-2 rounded-lg text-sm font-semibold" style={filter === value ? { background: colors.navy, color: 'white' } : { background: 'white', color: colors.navy }}>{label}</button>

  return <AdminPage title="Users" subtitle="Everyone with an account, and when they were last active."
    action={inactiveUsers.length > 0 && <button type="button" onClick={() => setPendingDelete(inactiveUsers)} className="px-4 py-2.5 rounded-xl font-bold text-sm text-white" style={{ background: colors.danger }}>Delete inactive ({inactiveUsers.length})</button>}>
    <Notice message={message} tone="success" />
    <Notice message={error} />
    <div className="flex flex-wrap items-center gap-2 mb-5">
      {filterButton('all', `All (${users?.length ?? 0})`)}
      {filterButton('active', 'Active (30 days)')}
      {filterButton('inactive', 'Inactive 60+ days')}
      <input type="search" aria-label="Search users" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or email" className="ml-auto rounded-xl px-4 py-2 outline-none text-sm w-full sm:w-64" style={inputStyle} />
    </div>
    {!users && !error && <Notice tone="muted" message="Loading users…" />}
    {users && <div className="rounded-2xl overflow-x-auto" style={cardStyle}>
      <table className="w-full text-sm min-w-[860px]">
        <thead><tr className="text-left" style={{ color: colors.muted }}>
          {['User', 'Role', 'Joined', 'Last active', 'Sessions', 'PDFs', 'Status', ''].map((heading) => <th key={heading} scope="col" className="px-4 py-3 font-semibold">{heading}</th>)}
        </tr></thead>
        <tbody>
          {visible.length === 0 && <tr><td colSpan={8} className="px-4 py-6" style={{ color: colors.muted }}>No users match.</td></tr>}
          {visible.map((user) => {
            const isSelf = user.id === currentUserId
            return <tr key={user.id} className="border-t" style={{ borderColor: 'rgba(17,53,139,0.08)', color: colors.navy }}>
              <td className="px-4 py-3"><p className="font-semibold">{user.name || '—'}{isSelf && ' (you)'}</p><p style={{ color: colors.muted }}>{user.email}</p></td>
              <td className="px-4 py-3 capitalize">{user.role}</td>
              <td className="px-4 py-3">{formatDate(user.createdAt)}</td>
              <td className="px-4 py-3" title={user.lastSignInAt ? `Last sign-in ${formatDate(user.lastSignInAt)}` : 'Never signed in'}>{formatDate(user.lastActive)}</td>
              <td className="px-4 py-3">{user.sessionCount}</td>
              <td className="px-4 py-3">{user.documentCount}</td>
              <td className="px-4 py-3"><span className="text-xs font-bold px-2 py-1 rounded-full whitespace-nowrap" style={user.inactive ? { background: colors.cloud, color: colors.muted } : user.active ? { background: 'rgba(199,239,102,0.45)', color: colors.navy } : { background: 'rgba(97,146,252,0.12)', color: colors.blue }}>{user.inactive ? 'Inactive 60d+' : user.active ? 'Active' : 'Idle'}</span></td>
              <td className="px-4 py-3 text-right whitespace-nowrap">
                {!isSelf && <>
                  <button type="button" disabled={busy === user.id} onClick={() => void changeRole(user)} className="text-sm font-semibold mr-4 disabled:opacity-50" style={{ color: colors.blue }}>{user.role === 'admin' ? 'Remove admin' : 'Make admin'}</button>
                  <button type="button" onClick={() => setPendingDelete([user])} className="text-sm font-semibold" style={{ color: colors.danger }}>Delete</button>
                </>}
              </td>
            </tr>
          })}
        </tbody>
      </table>
    </div>}
    {pendingDelete && <ConfirmModal
      title={pendingDelete.length === 1 ? 'Delete this account?' : `Delete ${pendingDelete.length} inactive accounts?`}
      body={<>
        <p className="mb-3">This permanently deletes the account{pendingDelete.length === 1 ? '' : 's'}, all interview history, uploaded PDFs, and reported videos. This can’t be undone.</p>
        <ul className="max-h-40 overflow-y-auto space-y-1">{pendingDelete.map((user) => <li key={user.id} style={{ color: colors.navy }}>• {user.name || user.email} <span style={{ color: colors.muted }}>— last active {formatDate(user.lastActive)}</span></li>)}</ul>
      </>}
      confirmLabel={pendingDelete.length === 1 ? 'Delete account' : `Delete ${pendingDelete.length} accounts`}
      busy={busy === 'delete'}
      onConfirm={confirmDelete}
      onCancel={() => setPendingDelete(null)} />}
  </AdminPage>
}
