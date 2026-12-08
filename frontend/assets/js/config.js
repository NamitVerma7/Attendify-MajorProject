export const APP_CONFIG = Object.freeze({
  APP_NAME: 'Attendify',
  API_BASE_URL: '/api/v1',
  TOKEN_STORAGE_KEY: 'attendify_access_token',
  USER_STORAGE_KEY: 'attendify_user',
  LIBRARY_STORAGE_KEY: 'attendify_library',
  SIDEBAR_COLLAPSED_KEY: 'attendify_sidebar_collapsed',
});

export const SUPER_ADMIN_NAV = [
  {
    section: 'Platform Control',
    items: [
      { label: 'Platform Console', href: '/super-admin/dashboard.html', icon: 'shield-check' },
    ],
  },
];

export const ADMIN_NAV = [
  {
    section: 'Overview',
    items: [
      { label: 'Overview', href: '/admin/dashboard.html', icon: 'layout-dashboard' },
      { label: 'Reports', href: '/admin/reports.html', icon: 'bar-chart-3' },
    ],
  },
  {
    section: 'Management',
    items: [
      { label: 'Students', href: '/admin/users.html', icon: 'users' },
      { label: 'Attendance', href: '/admin/attendance.html', icon: 'calendar-check' },
      { label: 'QR Management', href: '/admin/qr-management.html', icon: 'qr-code' },
      { label: 'Rooms', href: '/admin/rooms.html', icon: 'door-open' },
      { label: 'Seats Allocation', href: '/admin/seats.html', icon: 'armchair' },
    ],
  },
  {
    section: 'Billing & System',
    items: [
      { label: 'Fees & Payments', href: '/admin/fees.html', icon: 'wallet' },
      { label: 'Memberships', href: '/admin/memberships.html', icon: 'id-card' },
      { label: 'Notifications', href: '/admin/notifications.html', icon: 'bell' },
      { label: 'Settings', href: '/admin/settings.html', icon: 'settings' },
    ],
  },
];

export const STUDENT_NAV = [
  {
    section: 'Study Portal',
    items: [
      { label: 'Dashboard', href: '/student/dashboard.html', icon: 'layout-dashboard' },
      { label: 'Scan QR', href: '/student/scan-attendance.html', icon: 'scan-line' },
      { label: 'Attendance', href: '/student/attendance.html', icon: 'calendar-days' },
    ],
  },
  {
    section: 'Account & Billing',
    items: [
      { label: 'Membership', href: '/student/membership.html', icon: 'id-card' },
      { label: 'Fees & Receipts', href: '/student/payments.html', icon: 'receipt' },
    ],
  },
  {
    section: 'Productivity',
    items: [
      { label: 'To-Do List', href: '/student/todo.html', icon: 'check-square' },
      { label: 'Study Goals', href: '/student/goals.html', icon: 'target' },
      { label: 'Notifications', href: '/student/notifications.html', icon: 'bell' },
      { label: 'Profile', href: '/student/profile.html', icon: 'user-circle' },
    ],
  },
];
