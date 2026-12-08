import { ADMIN_NAV, APP_CONFIG, STUDENT_NAV, SUPER_ADMIN_NAV } from './config.js';
import { authStore } from './auth.js';
import { apiClient } from './api.js';
import { escapeHtml, openConfirmModal, showToast } from './ui.js';

const PORTAL_ROLES = {
  'super-admin': ['super_admin'],
  admin: ['library_admin'],
  student: ['student'],
};

function getInitials(name = 'User') {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('') || 'U';
}

function getNavSections(portal) {
  if (portal === 'super-admin') return SUPER_ADMIN_NAV;
  if (portal === 'admin') return ADMIN_NAV;
  return STUDENT_NAV;
}

function buildAvatarHtml(user) {
  if (user?.profilePhoto) {
    return `<img src="${escapeHtml(user.profilePhoto)}" alt="${escapeHtml(user.fullName || 'Profile')}">`;
  }
  return escapeHtml(getInitials(user?.fullName || 'User'));
}

function buildSidebarMarkup(portal, currentPath) {
  const sections = getNavSections(portal);
  const library = authStore.getLibrary();
  const brandLabel = library?.name ? library.name : 'Attendify';

  const navHtml = sections
    .map((group) => {
      const links = group.items
        .map((item) => {
          const isActive = currentPath.endsWith(item.href) ? 'active' : '';
          return `
            <a class="nav-link ${isActive}" href="${item.href}" title="${escapeHtml(item.label)}">
              <i data-lucide="${item.icon}"></i>
              <span>${escapeHtml(item.label)}</span>
            </a>
          `;
        })
        .join('');
      return `
        <div class="nav-section-label">${escapeHtml(group.section)}</div>
        ${links}
      `;
    })
    .join('');

  return `
    <div class="sidebar-brand">
      <a href="/index.html" class="brand-mark" title="${escapeHtml(brandLabel)}">
        <span class="brand-icon"><i data-lucide="book-open-check"></i></span>
        <span class="brand-text" style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(brandLabel)}</span>
      </a>
      <button type="button" class="sidebar-collapse-btn" id="sidebar-collapse-btn" aria-label="Collapse sidebar" title="Collapse sidebar">
        <i data-lucide="panel-left-close"></i>
      </button>
      <button type="button" class="sidebar-close-btn" id="sidebar-close-btn" aria-label="Close navigation">
        <i data-lucide="x"></i>
      </button>
    </div>
    <nav class="sidebar-nav" aria-label="Primary navigation">
      ${navHtml}
    </nav>
    <div class="sidebar-footer">
      <div class="flex items-center justify-between sidebar-api-row" style="font-size: 0.76rem; margin-bottom: 0.55rem;">
        <span class="text-secondary">System Status</span>
        <span class="badge" id="api-status-badge">Checking...</span>
      </div>
      <button type="button" class="btn btn-outline btn-sm" id="sidebar-logout-btn" style="width: 100%;" title="Sign Out">
        <i data-lucide="log-out"></i>
        <span class="sidebar-logout-label">Logout</span>
      </button>
    </div>
  `;
}

function buildTopbarMarkup(pageTitle, portal) {
  const storedUser = authStore.getUser();
  const displayName = storedUser?.fullName || (portal === 'student' ? 'Student' : 'Administrator');
  const roleLabel = storedUser?.role ? storedUser.role.replace('_', ' ') : portal;
  const portalHome = authStore.getHomeRoute(storedUser?.role || portal);
  const portalCrumb = portal === 'super-admin' ? 'Platform' : portal === 'admin' ? 'Admin' : 'Student';

  const notifHref = portal === 'super-admin' ? '/super-admin/dashboard.html' : `/${portal}/notifications.html`;
  const settingsHref =
    portal === 'student'
      ? '/student/profile.html'
      : portal === 'admin'
        ? '/admin/settings.html'
        : '/super-admin/dashboard.html';

  return `
    <div class="topbar-left">
      <button type="button" class="mobile-menu-btn" id="mobile-menu-btn" aria-label="Open navigation">
        <i data-lucide="menu"></i>
      </button>
      <button type="button" class="desktop-expand-btn" id="desktop-expand-btn" aria-label="Expand sidebar" title="Expand sidebar">
        <i data-lucide="panel-left-open"></i>
      </button>
      <div class="topbar-breadcrumb-wrap">
        <nav class="breadcrumbs" aria-label="Breadcrumb">
          <a href="${portalHome}">Attendify</a>
          <span>/</span>
          <span>${escapeHtml(portalCrumb)}</span>
          <span>/</span>
          <span>${escapeHtml(pageTitle)}</span>
        </nav>
        <h1 class="page-heading">${escapeHtml(pageTitle)}</h1>
      </div>
    </div>

    <div class="topbar-center">
      <i data-lucide="search" class="topbar-search-icon"></i>
      <input
        type="search"
        class="topbar-search-input"
        id="global-topbar-search"
        placeholder="Quick jump to pages..."
        autocomplete="off"
        aria-label="Quick navigation search"
      >
      <div class="topbar-search-results hidden" id="global-search-results"></div>
    </div>

    <div class="topbar-actions">
      <a href="${notifHref}" class="notif-icon-btn" aria-label="Notifications" title="Notifications">
        <i data-lucide="bell"></i>
        <span class="notif-count-dot hidden" id="topbar-unread-dot">0</span>
      </a>

      <div class="user-dropdown-wrap">
        <button type="button" class="user-pill-btn" id="user-dropdown-trigger" aria-expanded="false" aria-haspopup="menu">
          <div class="user-avatar">${buildAvatarHtml(storedUser)}</div>
          <div class="user-meta">
            <span class="user-name">${escapeHtml(displayName)}</span>
            <span class="user-role">${escapeHtml(roleLabel)}</span>
          </div>
          <i data-lucide="chevron-down" style="width:15px; height:15px; color:var(--text-muted);"></i>
        </button>

        <div class="dropdown-menu" id="user-dropdown-menu" role="menu">
          <a href="${settingsHref}" class="dropdown-item" role="menuitem">
            <i data-lucide="${portal === 'student' ? 'user-circle' : 'settings'}"></i>
            <span>${portal === 'student' ? 'My Profile' : 'Library Settings'}</span>
          </a>
          <a href="${notifHref}" class="dropdown-item" role="menuitem">
            <i data-lucide="bell"></i>
            <span>Notifications</span>
          </a>
          <hr class="dropdown-divider">
          <button type="button" class="dropdown-item text-danger" id="dropdown-logout-btn" role="menuitem">
            <i data-lucide="log-out"></i>
            <span>Logout</span>
          </button>
        </div>
      </div>
    </div>
  `;
}

function setupQuickSearch(portal) {
  const input = document.getElementById('global-topbar-search');
  const resultsBox = document.getElementById('global-search-results');
  if (!input || !resultsBox) return;

  const allItems = getNavSections(portal).flatMap((sec) =>
    sec.items.map((item) => ({ ...item, section: sec.section }))
  );

  const renderMatches = (query) => {
    const q = query.trim().toLowerCase();
    if (!q) {
      resultsBox.classList.add('hidden');
      return;
    }

    const matches = allItems
      .filter((item) => item.label.toLowerCase().includes(q) || item.section.toLowerCase().includes(q))
      .slice(0, 6);

    if (matches.length === 0) {
      resultsBox.innerHTML = '<div class="topbar-search-item text-secondary">No matching page</div>';
    } else {
      resultsBox.innerHTML = matches
        .map(
          (m) => `
          <a href="${m.href}" class="topbar-search-item">
            <span>${escapeHtml(m.label)}</span>
            <span class="text-xs text-muted">${escapeHtml(m.section)}</span>
          </a>
        `
        )
        .join('');
    }
    resultsBox.classList.remove('hidden');
  };

  input.addEventListener('input', () => renderMatches(input.value));
  input.addEventListener('focus', () => {
    if (input.value.trim()) renderMatches(input.value);
  });

  document.addEventListener('click', (e) => {
    if (!input.contains(e.target) && !resultsBox.contains(e.target)) {
      resultsBox.classList.add('hidden');
    }
  });
}

async function refreshApiHealthAndUnread(portal) {
  const badge = document.getElementById('api-status-badge');
  if (badge) {
    try {
      const res = await apiClient.checkHealth();
      const dbStatus = res?.data?.database?.status || 'unknown';
      badge.className = dbStatus === 'connected' ? 'badge badge-success' : 'badge badge-warning';
      badge.textContent = dbStatus === 'connected' ? 'Online · DB' : 'API Online';
    } catch {
      badge.className = 'badge badge-danger';
      badge.textContent = 'Offline';
    }
  }

  if (portal !== 'super-admin') {
    const dot = document.getElementById('topbar-unread-dot');
    if (dot) {
      try {
        const res = await apiClient.get('/notifications');
        const unread = res?.data?.unreadCount || 0;
        if (unread > 0) {
          dot.textContent = unread > 99 ? '99+' : String(unread);
          dot.classList.remove('hidden');
        } else {
          dot.classList.add('hidden');
        }
      } catch {
        // Non-blocking
      }
    }
  }
}

export async function initAppShell() {
  const portal = document.body.dataset.portal;
  if (!portal) {
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  // Apply persisted desktop collapsed state early
  if (localStorage.getItem(APP_CONFIG.SIDEBAR_COLLAPSED_KEY) === 'true') {
    document.body.classList.add('sidebar-collapsed');
  }

  const allowedRoles = PORTAL_ROLES[portal] || [];
  const session = await authStore.requireAuth(allowedRoles);
  if (!session) return;

  const pageTitle = document.body.dataset.pageTitle || 'Dashboard';
  const sidebarEl = document.getElementById('app-sidebar');
  const topbarEl = document.getElementById('app-topbar');
  const backdropEl = document.getElementById('sidebar-backdrop');

  if (sidebarEl) {
    sidebarEl.innerHTML = buildSidebarMarkup(portal, window.location.pathname);
  }

  if (topbarEl) {
    topbarEl.innerHTML = buildTopbarMarkup(pageTitle, portal);
  }

  const openDrawer = () => {
    sidebarEl?.classList.add('open');
    backdropEl?.classList.add('visible');
  };

  const closeDrawer = () => {
    sidebarEl?.classList.remove('open');
    backdropEl?.classList.remove('visible');
  };

  const setDesktopCollapsed = (collapsed) => {
    document.body.classList.toggle('sidebar-collapsed', collapsed);
    localStorage.setItem(APP_CONFIG.SIDEBAR_COLLAPSED_KEY, String(collapsed));
  };

  document.getElementById('mobile-menu-btn')?.addEventListener('click', openDrawer);
  document.getElementById('sidebar-close-btn')?.addEventListener('click', closeDrawer);
  backdropEl?.addEventListener('click', closeDrawer);

  document.getElementById('sidebar-collapse-btn')?.addEventListener('click', () => setDesktopCollapsed(true));
  document.getElementById('desktop-expand-btn')?.addEventListener('click', () => setDesktopCollapsed(false));

  // User dropdown toggle
  const triggerBtn = document.getElementById('user-dropdown-trigger');
  const menuEl = document.getElementById('user-dropdown-menu');

  triggerBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = menuEl?.classList.toggle('open');
    triggerBtn.setAttribute('aria-expanded', String(Boolean(isOpen)));
  });

  document.addEventListener('click', (e) => {
    if (menuEl && !menuEl.contains(e.target) && !triggerBtn?.contains(e.target)) {
      menuEl.classList.remove('open');
      triggerBtn?.setAttribute('aria-expanded', 'false');
    }
  });

  const handleLogout = async () => {
    const confirmed = await openConfirmModal({
      title: 'Sign Out',
      message: 'Are you sure you want to end your current session?',
      confirmText: 'Sign Out',
    });
    if (confirmed) {
      showToast('Signing out...', 'success');
      await authStore.logout('/login.html');
    }
  };

  document.getElementById('sidebar-logout-btn')?.addEventListener('click', handleLogout);
  document.getElementById('dropdown-logout-btn')?.addEventListener('click', handleLogout);

  setupQuickSearch(portal);

  if (window.lucide) {
    window.lucide.createIcons();
  }

  refreshApiHealthAndUnread(portal);
  document.dispatchEvent(new CustomEvent('attendify:auth-ready', { detail: session }));
}

document.addEventListener('DOMContentLoaded', initAppShell);
