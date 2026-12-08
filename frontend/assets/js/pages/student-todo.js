import { apiClient } from '../api.js';
import { escapeHtml, openConfirmModal, renderEmptyState, setButtonLoading, showToast } from '../ui.js';
import { validateForm, validators } from '../validation.js';

function toggleModal(id, open) {
  document.getElementById(id)?.classList.toggle('open', open);
}

async function loadTodos() {
  const filter = document.getElementById('todo-status-filter')?.value || '';
  const query = filter ? `?completed=${encodeURIComponent(filter)}` : '';
  const res = await apiClient.get(`/todos${query}`);
  const { tasks, summary } = res.data;

  document.getElementById('todo-kpi-total').textContent = summary.totalTasks;
  document.getElementById('todo-kpi-completed').textContent = summary.completedTasks;
  document.getElementById('todo-kpi-pending').textContent = summary.pendingTasks;
  document.getElementById('todo-kpi-percent').textContent = `${summary.completionPercentage}%`;

  const container = document.getElementById('todo-list-container');
  if (!container) return;

  if (!tasks || tasks.length === 0) {
    container.innerHTML = renderEmptyState({
      icon: 'check-square',
      title: 'No tasks yet',
      description: 'Add study tasks, deadlines, and priorities to stay organized.',
    });
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  container.innerHTML = tasks
    .map((t) => {
      const priorityBadge =
        t.priority === 'high' ? 'badge-danger' : t.priority === 'medium' ? 'badge-warning' : 'badge-success';
      return `
        <div class="card mb-2" style="${t.completed ? 'opacity: 0.72;' : ''}">
          <div class="flex items-center justify-between gap-2" style="flex-wrap: wrap;">
            <label class="flex items-center gap-2" style="cursor: pointer; flex: 1;">
              <input type="checkbox" data-toggle-todo="${escapeHtml(t._id)}" ${t.completed ? 'checked' : ''}>
              <div>
                <strong style="${t.completed ? 'text-decoration: line-through;' : ''}">${escapeHtml(t.title)}</strong>
                ${t.description ? `<div class="text-secondary" style="font-size: 0.84rem;">${escapeHtml(t.description)}</div>` : ''}
              </div>
            </label>
            <div class="flex items-center gap-1">
              <span class="badge ${priorityBadge}">${escapeHtml(t.priority)}</span>
              ${t.dueDate ? `<span class="badge">${new Date(t.dueDate).toLocaleDateString()}</span>` : ''}
              <button type="button" class="btn btn-outline btn-sm" data-edit-todo="${escapeHtml(t._id)}" data-title="${escapeHtml(t.title)}" data-desc="${escapeHtml(t.description || '')}" data-priority="${escapeHtml(t.priority)}" data-due="${t.dueDate ? new Date(t.dueDate).toISOString().slice(0, 10) : ''}">Edit</button>
              <button type="button" class="btn btn-danger btn-sm" data-delete-todo="${escapeHtml(t._id)}">Delete</button>
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

document.addEventListener('attendify:auth-ready', () => {
  loadTodos().catch((err) => showToast(err.message, 'danger'));

  document.getElementById('todo-status-filter')?.addEventListener('change', () => {
    loadTodos().catch((err) => showToast(err.message, 'danger'));
  });

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => toggleModal(btn.dataset.closeModal, false));
  });

  document.getElementById('create-todo-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const valid = validateForm(form, { title: [(v) => validators.required(v, 'Task title')] });
    if (!valid) return;

    const btn = form.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Adding...');
    try {
      await apiClient.post('/todos', {
        title: form.elements.title.value.trim(),
        description: form.elements.description.value.trim(),
        priority: form.elements.priority.value,
        dueDate: form.elements.dueDate.value || undefined,
      });
      showToast('Task added.', 'success');
      form.reset();
      await loadTodos();
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('edit-todo-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const btn = form.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Saving...');
    try {
      await apiClient.patch(`/todos/${form.elements.todoId.value}`, {
        title: form.elements.title.value.trim(),
        description: form.elements.description.value.trim(),
        priority: form.elements.priority.value,
        dueDate: form.elements.dueDate.value || null,
      });
      showToast('Task updated.', 'success');
      toggleModal('edit-todo-modal', false);
      await loadTodos();
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('todo-list-container')?.addEventListener('change', async (e) => {
    const cb = e.target.closest('[data-toggle-todo]');
    if (!cb) return;
    try {
      await apiClient.patch(`/todos/${cb.dataset.toggleTodo}`, { completed: cb.checked });
      await loadTodos();
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  document.getElementById('todo-list-container')?.addEventListener('click', async (e) => {
    const editBtn = e.target.closest('[data-edit-todo]');
    if (editBtn) {
      const form = document.getElementById('edit-todo-form');
      if (form) {
        form.elements.todoId.value = editBtn.dataset.editTodo;
        form.elements.title.value = editBtn.dataset.title;
        form.elements.description.value = editBtn.dataset.desc;
        form.elements.priority.value = editBtn.dataset.priority;
        form.elements.dueDate.value = editBtn.dataset.due;
        toggleModal('edit-todo-modal', true);
      }
      return;
    }

    const delBtn = e.target.closest('[data-delete-todo]');
    if (delBtn) {
      const confirmed = await openConfirmModal({
        title: 'Delete Task',
        message: 'Remove this task from your to-do list?',
        danger: true,
      });
      if (!confirmed) return;
      try {
        await apiClient.delete(`/todos/${delBtn.dataset.deleteTodo}`);
        showToast('Task deleted.', 'success');
        await loadTodos();
      } catch (err) {
        showToast(err.message, 'danger');
      }
    }
  });
});

