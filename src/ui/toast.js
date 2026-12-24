/**
 * Unified Bottom Toast Notification System
 * Types: 'info' | 'success' | 'warn' | 'error'
 */

let containerEl = null;

function ensureContainer() {
  if (containerEl && document.body.contains(containerEl)) return containerEl;
  containerEl = document.createElement('div');
  containerEl.id = 'toast-container';
  containerEl.className = 'toast-container';
  document.body.appendChild(containerEl);
  return containerEl;
}

export function showToast(message, type = 'info', duration = 2800) {
  if (!message) return;
  const root = ensureContainer();
  const item = document.createElement('div');
  item.className = `toast-item toast-${type}`;
  item.textContent = String(message);
  item.addEventListener('click', () => item.remove());
  root.appendChild(item);

  requestAnimationFrame(() => item.classList.add('show'));

  setTimeout(() => {
    item.classList.remove('show');
    setTimeout(() => item.remove(), 220);
  }, Math.max(1200, duration));
}
