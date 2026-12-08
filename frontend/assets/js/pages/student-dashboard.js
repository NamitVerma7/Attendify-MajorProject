import { apiClient } from '../api.js';
import { escapeHtml, renderEmptyState, setButtonLoading, showToast } from '../ui.js';

function getGreetingPrefix() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function getInitials(name = 'ST') {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('') || 'ST';
}

function renderAttendanceCalendar(calData) {
  const container = document.getElementById('student-attendance-calendar');
  const labelEl = document.getElementById('student-calendar-month-label');
  if (!container || !calData) return;

  const { month, daysInMonth, todayKey, daysMap } = calData;
  const [year, mon] = month.split('-').map(Number);
  const monthDate = new Date(year, mon - 1, 1);
  if (labelEl) {
    labelEl.textContent = monthDate.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }

  const firstWeekday = monthDate.getDay();
  const headers = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
    .map((d) => `<div style="text-align:center; font-size:0.72rem; font-weight:700; color:var(--text-muted);">${d}</div>`)
    .join('');

  const blanks = Array.from({ length: firstWeekday })
    .map(() => '<div></div>')
    .join('');

  const dayCells = Array.from({ length: daysInMonth })
    .map((_, idx) => {
      const day = idx + 1;
      const dateKey = `${month}-${String(day).padStart(2, '0')}`;
      const weekday = new Date(year, mon - 1, day).getDay();
      const isHoliday = weekday === 0; // Sunday holiday indicator
      const info = daysMap[dateKey];
      const isToday = dateKey === todayKey;
      const isFuture = dateKey > todayKey;

      let bg = 'var(--bg-neutral)';
      let color = 'var(--text-secondary)';
      let border = '1px solid var(--border-color)';
      let title = 'Upcoming';

      if (info) {
        bg = 'var(--color-success-bg)';
        color = 'var(--color-forest)';
        border = '1px solid var(--color-sage)';
        title = `Present · ${info.minutes} min`;
      } else if (isHoliday && !isFuture) {
        bg = 'var(--bg-neutral)';
        color = 'var(--text-muted)';
        title = 'Holiday (Sunday)';
      } else if (!isFuture && !isToday) {
        bg = 'var(--color-danger-bg)';
        color = 'var(--color-danger)';
        border = '1px solid #E7C8C4';
        title = 'Absent';
      } else if (isFuture) {
        bg = 'var(--bg-main)';
        color = 'var(--text-muted)';
      }

      if (isToday) {
        border = '2px solid var(--color-forest)';
      }

      return `
        <div
          style="padding: 0.42rem 0.2rem; border-radius: 8px; text-align: center; font-size: 0.78rem; font-weight: 600; background:${bg}; color:${color}; border:${border};"
          title="${escapeHtml(title)}"
        >
          ${day}
        </div>
      `;
    })
    .join('');

  container.innerHTML = `
    <div style="display:grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 0.35rem;">
      ${headers}
      ${blanks}
      ${dayCells}
    </div>
    <div class="flex gap-1 mt-2 flex-wrap" style="font-size: 0.74rem;">
      <span class="badge badge-success">Present</span>
      <span class="badge badge-danger">Absent</span>
      <span class="badge" style="background: var(--bg-neutral); color: var(--text-secondary);">Holiday</span>
      <span class="badge" style="border: 1.5px solid var(--color-forest); background: transparent;">Today</span>
    </div>
  `;
}

function renderProductivityGoals(goalsData) {
  const el = document.getElementById('student-productivity-goals');
  if (!el) return;
  const goals = (goalsData?.goals || []).slice(0, 3);
  if (goals.length === 0) {
    el.innerHTML = `<p class="text-secondary" style="font-size: 0.85rem;">No study goals set yet. <a href="/student/goals.html" style="font-weight:600;">Set a weekly or monthly goal</a>.</p>`;
    return;
  }

  el.innerHTML = goals
    .map(
      (g) => `
      <div style="margin-bottom: 0.75rem;">
        <div class="flex items-center justify-between" style="font-size: 0.84rem;">
          <span><strong>${escapeHtml(g.title)}</strong> <span class="text-muted">(${escapeHtml(g.periodType)})</span></span>
          <strong>${g.effectiveHours}/${g.targetHours}h · ${g.progressPercent}%</strong>
        </div>
        <div class="qr-countdown-bar mt-1" style="max-width: 100%; height: 7px;">
          <div class="qr-countdown-fill" style="width: ${g.progressPercent}%;"></div>
        </div>
      </div>
    `
    )
    .join('');
}

function renderDailyTasks(todoData) {
  const el = document.getElementById('student-daily-tasks');
  if (!el) return;
  const tasks = (todoData?.tasks || []).slice(0, 4);
  if (tasks.length === 0) {
    el.innerHTML = `<p class="text-secondary" style="font-size: 0.85rem;">No tasks queued. <a href="/student/todo.html" style="font-weight:600;">Add a study task</a>.</p>`;
    return;
  }

  el.innerHTML = tasks
    .map(
      (t) => `
      <label class="flex items-center justify-between gap-2" style="padding: 0.42rem 0; border-bottom: 1px solid var(--border-color); font-size: 0.86rem; cursor: pointer;">
        <span class="flex items-center gap-1" style="min-width:0;">
          <input type="checkbox" data-dash-todo="${escapeHtml(t._id)}" ${t.completed ? 'checked' : ''}>
          <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; ${t.completed ? 'text-decoration:line-through; color:var(--text-muted);' : ''}">
            ${escapeHtml(t.title)}
          </span>
        </span>
        <span class="badge ${t.priority === 'high' ? 'badge-danger' : t.priority === 'medium' ? 'badge-warning' : 'badge-success'}">${escapeHtml(t.priority)}</span>
      </label>
    `
    )
    .join('');
}

document.addEventListener('attendify:auth-ready', async (event) => {
  const { user, library } = event.detail || {};
  if (!user) return;

  const heading = document.getElementById('student-welcome-heading');
  const dateEl = document.getElementById('student-current-date');
  const avatarEl = document.getElementById('student-hero-avatar');

  if (heading) heading.textContent = `${getGreetingPrefix()}, ${user.fullName}`;
  if (dateEl) {
    const todayFormatted = new Date().toLocaleDateString(undefined, {
      weekday: 'long',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
    dateEl.textContent = `${todayFormatted} · ${library ? `${library.name} (${library.code})` : 'Student Workspace'} · ID: ${user.studentCode || '—'}`;
  }
  if (avatarEl) {
    if (user.profilePhoto) {
      avatarEl.innerHTML = `<img src="${escapeHtml(user.profilePhoto)}" alt="${escapeHtml(user.fullName)}">`;
    } else {
      avatarEl.textContent = getInitials(user.fullName);
    }
  }

  try {
    const [attStatusRes, attHistRes, feeRes, memRes, seatRes, calRes, todoRes, goalRes, notifRes, myAdminRes] =
      await Promise.all([
        apiClient.get('/attendance/my/status'),
        apiClient.get('/attendance/my/history?limit=4'),
        apiClient.get('/fees/my-dashboard'),
        apiClient.get('/memberships/my'),
        apiClient.get('/seats/my'),
        apiClient.get('/attendance/my/calendar'),
        apiClient.get('/todos'),
        apiClient.get('/goals'),
        apiClient.get('/notifications'),
        apiClient.get('/users/student/my-admin'),
      ]);

    const myAdminEl = document.getElementById('student-assigned-admin-info');
    if (myAdminEl && myAdminRes?.data) {
      const { admin, library: libInfo } = myAdminRes.data;
      const libText = libInfo ? `${libInfo.name}${libInfo.city ? ` (${libInfo.city})` : ''} · ${libInfo.openingTime}–${libInfo.closingTime}` : '';
      const admText = admin ? `Admin: ${admin.fullName}` : '';
      myAdminEl.textContent = [libText, admText].filter(Boolean).join(' · ');
    }

    // Welcome badges
    const mem = memRes.data;
    const memBadge = document.getElementById('student-membership-badge');
    if (memBadge) {
      memBadge.textContent = mem ? `${mem.planName} (${mem.status})` : 'No Active Plan';
      memBadge.className = `badge ${mem?.status === 'active' ? 'badge-success' : 'badge-warning'}`;
    }

    const seat = seatRes.data;
    const seatBadge = document.getElementById('student-seat-badge');
    if (seatBadge) {
      seatBadge.textContent = seat ? `Seat ${seat.seatNumber}` : 'Seat: Unassigned';
    }

    const todayBadge = document.getElementById('student-today-badge');
    if (todayBadge && attStatusRes.data) {
      todayBadge.textContent = attStatusRes.data.checkedIn ? 'Inside Now' : 'Not Checked In';
      todayBadge.className = `badge ${attStatusRes.data.checkedIn ? 'badge-success' : ''}`;
    }

    // 4 KPIs
    if (calRes.data) {
      renderAttendanceCalendar(calRes.data);
      const elapsedDays = Math.max(1, new Date().getDate());
      const pct = Math.min(100, Math.round((calRes.data.presentDays / elapsedDays) * 100));
      document.getElementById('student-month-percent').textContent = `${pct}%`;
      document.getElementById('student-month-days').textContent = `${calRes.data.presentDays} day(s) present`;
    }

    const totalHours = ((attHistRes.data?.summary?.totalMinutes || 0) / 60).toFixed(1);
    const monthHours = ((attStatusRes.data?.monthMinutes || 0) / 60).toFixed(1);
    document.getElementById('student-total-hours').textContent = `${totalHours} hrs`;
    document.getElementById('student-month-hours').textContent = `${monthHours} hrs this month`;

    if (feeRes.data?.summary) {
      document.getElementById('student-remaining-fee').textContent = `₹${Number(
        feeRes.data.summary.remainingBalance || 0
      ).toLocaleString('en-IN')}`;
      document.getElementById('student-next-due').textContent = feeRes.data.summary.nextDueDate
        ? `Due ${new Date(feeRes.data.summary.nextDueDate).toLocaleDateString()}`
        : 'All dues cleared';
    }

    if (todoRes.data?.summary) {
      document.getElementById('student-pending-tasks').textContent = todoRes.data.summary.pendingTasks;
      document.getElementById('student-task-completion').textContent = `${todoRes.data.summary.completionPercentage}% completed`;
    }

    renderProductivityGoals(goalRes.data);
    renderDailyTasks(todoRes.data);

    // Recent Activity cards
    const lastAttEl = document.getElementById('student-last-attendance');
    if (lastAttEl) {
      const records = attHistRes.data?.records || [];
      lastAttEl.innerHTML = records.length
        ? records
            .map(
              (a) => `
          <div class="flex items-center justify-between" style="padding: 0.5rem 0; border-bottom: 1px solid var(--border-color); font-size: 0.84rem;">
            <div>
              <strong>${escapeHtml(a.roomId?.name || 'Study Room')}</strong>
              <div class="text-xs text-secondary">${escapeHtml(a.dateKey)}</div>
            </div>
            <span class="badge ${a.status === 'checked_in' ? 'badge-success' : ''}">
              ${a.durationMinutes ? `${a.durationMinutes} min` : 'Active'}
            </span>
          </div>
        `
            )
            .join('')
        : renderEmptyState({ icon: 'calendar-days', title: 'No attendance yet' });
    }

    const recentPayEl = document.getElementById('student-recent-payments');
    if (recentPayEl) {
      const payments = (feeRes.data?.payments || []).slice(0, 4);
      recentPayEl.innerHTML = payments.length
        ? payments
            .map(
              (p) => `
          <div class="flex items-center justify-between" style="padding: 0.5rem 0; border-bottom: 1px solid var(--border-color); font-size: 0.84rem;">
            <div>
              <strong>${escapeHtml(p.receiptNumber)}</strong>
              <div class="text-xs text-secondary">${new Date(p.paidAt).toLocaleDateString()} · ${escapeHtml(String(p.paymentMethod).toUpperCase())}</div>
            </div>
            <strong>₹${p.amount}</strong>
          </div>
        `
            )
            .join('')
        : renderEmptyState({ icon: 'receipt', title: 'No payments yet' });
    }

    const notifBox = document.getElementById('student-recent-notifications');
    if (notifBox) {
      const list = (notifRes.data?.notifications || []).slice(0, 4);
      notifBox.innerHTML = list.length
        ? list
            .map(
              (n) => `
          <div style="padding: 0.5rem 0; border-bottom: 1px solid var(--border-color); font-size: 0.84rem;">
            <div class="flex items-center justify-between gap-1">
              <strong>${escapeHtml(n.title)}</strong>
              <span class="badge">${escapeHtml(n.type.replace('_', ' '))}</span>
            </div>
            <p class="text-secondary mt-1" style="font-size: 0.8rem;">${escapeHtml(n.message)}</p>
          </div>
        `
            )
            .join('')
        : renderEmptyState({ icon: 'bell', title: 'No notifications yet' });
    }

    if (window.lucide) window.lucide.createIcons();
  } catch {
    // Non-blocking
  }

  // Inline task completion toggle
  document.getElementById('student-daily-tasks')?.addEventListener('change', async (e) => {
    const cb = e.target.closest('[data-dash-todo]');
    if (!cb) return;
    try {
      await apiClient.patch(`/todos/${cb.dataset.dashTodo}`, { completed: cb.checked });
      const todoRes = await apiClient.get('/todos');
      renderDailyTasks(todoRes.data);
      if (todoRes.data?.summary) {
        document.getElementById('student-pending-tasks').textContent = todoRes.data.summary.pendingTasks;
        document.getElementById('student-task-completion').textContent = `${todoRes.data.summary.completionPercentage}% completed`;
      }
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  // Student AI Assistant
  const aiForm = document.getElementById('student-ai-form');
  const aiInput = document.getElementById('student-ai-input');
  const aiRespBox = document.getElementById('student-ai-response');
  const aiBadge = document.getElementById('student-ai-mode-badge');

  const askAssistant = async (question) => {
    const btn = aiForm?.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Thinking...');
    try {
      const res = await apiClient.post('/ai/student-assistant', { question });
      if (aiBadge) {
        aiBadge.textContent = res.data.source === 'llm' ? 'LLM Connected' : 'Data Assistant';
        aiBadge.className = 'badge badge-success';
      }
      if (aiRespBox) {
        aiRespBox.classList.remove('hidden');
        aiRespBox.innerHTML = `<p style="font-size: 0.9rem;">${escapeHtml(res.data.answer)}</p>`;
      }
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
    }
  };

  aiForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = aiInput?.value.trim();
    if (!q) return;
    await askAssistant(q);
  });

  document.querySelectorAll('[data-ai-prompt]').forEach((chip) => {
    chip.addEventListener('click', async () => {
      if (aiInput) aiInput.value = chip.dataset.aiPrompt;
      await askAssistant(chip.dataset.aiPrompt);
    });
  });
});
