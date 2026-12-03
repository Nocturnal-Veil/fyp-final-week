// path= components/shared/Sidebar.tsx
"use client"

import Link from 'next/link'

const navItems = [
  { id: 'home', label: 'Home', href: '/dashboard', icon: HomeIcon },
  { id: 'practice', label: 'Practice', href: '/dashboard/interview-curated', icon: PracticeIcon },
  { id: 'content', label: 'My Content', href: '/dashboard/content', icon: ContentIcon },
  { id: 'history', label: 'Practice History', href: '/dashboard/history', icon: HistoryIcon },
  { id: 'progress', label: 'Progress Stats', href: '/dashboard/progress', icon: ProgressIcon },
  { id: 'profile', label: 'Profile', href: '/dashboard/profile', icon: ProfileIcon },
]

const adminItems = [
  { id: 'admin-dashboard', label: 'Dashboard', href: '/dashboard/admin', icon: DashIcon },
  { id: 'create-bank', label: 'Create Question Bank', href: '/dashboard/admin/create', icon: PlusIcon },
  { id: 'manage-banks', label: 'Manage Question Banks', href: '/dashboard/admin/banks', icon: ContentIcon },
  { id: 'users', label: 'Users', href: '/dashboard/admin/users', icon: ProfileIcon },
  { id: 'analytics', label: 'Analytics', href: '/dashboard/admin/analytics', icon: HistoryIcon },
  { id: 'video-reports', label: 'Video reports', href: '/dashboard/admin/video-reports', icon: HistoryIcon },
]

interface Props {
  mode: 'user' | 'admin'
  activePath: string
  collapsed: boolean
  onToggle: () => void
  onLogout: () => void
}

export default function Sidebar({ mode, activePath, collapsed, onToggle, onLogout }: Props) {
  const items = mode === 'admin' ? adminItems : navItems

  return (
    <aside
      className="hidden md:flex flex-col sticky top-0 h-screen transition-all duration-300 z-20"
      style={{
        width: collapsed ? 80 : 272,
        background: '#11358B',
        flexShrink: 0,
      }}>
      {/* Logo */}
      <div className="flex items-center gap-3 px-5 py-6 border-b" style={{ borderColor: 'rgba(255,255,255,0.08)' }}>
        <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: '#C7EF66' }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
            <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" stroke="#11358B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </div>
        {!collapsed && <span className="text-base font-bold" style={{ color: '#EFF0F4' }}>Auxilio AI</span>}
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
        {items.map(({ id, label, href, icon: Icon }) => {
          const isActive = activePath === href
            || (id === 'practice' && activePath.startsWith('/dashboard/interview'))
            || (id === 'manage-banks' && activePath.startsWith(`${href}/`))
          return (
            <Link key={id} href={href}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-200 text-left"
              style={{
                background: isActive ? '#C7EF66' : 'transparent',
              }}
              onMouseEnter={e => { if (!isActive) e.currentTarget.style.background = 'rgba(255,255,255,0.08)' }}
              onMouseLeave={e => { if (!isActive) e.currentTarget.style.background = 'transparent' }}>
              <Icon size={22} color={isActive ? '#11358B' : '#FFFFFF'} />
              {!collapsed && (
                <span className="text-base font-semibold" style={{ color: isActive ? '#11358B' : '#FFFFFF' }}>
                  {label}
                </span>
              )}
            </Link>
          )
        })}
      </nav>

      {/* Bottom */}
      <div className="px-3 py-5 border-t space-y-1" style={{ borderColor: 'rgba(255,255,255,0.08)' }}>
        <button onClick={onToggle}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-200"
          style={{ color: '#FFFFFF' }}
          onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.08)'}
          onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <path d={collapsed ? 'M9 18l6-6-6-6' : 'M15 18l-6-6 6-6'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          {!collapsed && <span className="text-base font-medium">Collapse</span>}
        </button>
        <button onClick={onLogout}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-200"
          style={{ color: '#FFFFFF' }}
          onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.08)'}
          onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <path d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          {!collapsed && <span className="text-base font-medium">Sign Out</span>}
        </button>
      </div>
    </aside>
  )
}

function HomeIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
      <polyline points="9 22 9 12 15 12 15 22" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  )
}

function PracticeIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  )
}

function ContentIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
      <polyline points="14 2 14 8 20 8" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
      <line x1="16" y1="13" x2="8" y2="13" stroke={color} strokeWidth="1.8" strokeLinecap="round"/>
      <line x1="16" y1="17" x2="8" y2="17" stroke={color} strokeWidth="1.8" strokeLinecap="round"/>
    </svg>
  )
}

function HistoryIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="10" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
      <polyline points="12 6 12 12 16 14" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  )
}

function ProgressIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M4 20V11M10 20V5M16 20v-7M22 20H2" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function ProfileIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="8" r="4" stroke={color} strokeWidth="1.8" />
      <path d="M4 21a8 8 0 0116 0" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

function PlusIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <rect x="3" y="3" width="18" height="18" rx="2" stroke={color} strokeWidth="1.8" />
      <path d="M12 8v8M8 12h8" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

function DashIcon({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <rect x="3" y="3" width="7" height="7" rx="1" stroke={color} strokeWidth="1.8" />
      <rect x="14" y="3" width="7" height="7" rx="1" stroke={color} strokeWidth="1.8" />
      <rect x="14" y="14" width="7" height="7" rx="1" stroke={color} strokeWidth="1.8" />
      <rect x="3" y="14" width="7" height="7" rx="1" stroke={color} strokeWidth="1.8" />
    </svg>
  )
}
