/**
 * Safe Storage & Full Data Backup / Restore Utility
 *
 * - safeSetItem(): catches QuotaExceededError and notifies the user via toast.
 * - getStorageUsageKB(): estimates current localStorage usage in KB.
 * - exportFullBackup(): downloads a single JSON backup of all classes, shapes,
 *   arenas, sounds, AI projects, and settings.
 * - importFullBackup(): validates and restores a JSON backup file safely.
 */

import { showToast } from '../ui/toast.js';

export const BACKUP_KEYS = [
  'archetypes_custom_classes_v2',
  'archetypes_global_shapes_v1',
  'archetypes_custom_arenas_v1',
  'archetypes_global_sounds_v1',
  'archetypes_ai_projects_v1',
  'archetypes_settings_v1',
  'archetypes_keybinds_v1',
  'archetypes_move_mode',
  'archetypes_transition',
  'archetypes_name',
];

export function safeSetItem(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err) {
    console.warn('[Storage Error]', key, err);
    showToast('저장 공간이 부족하거나 저장에 실패했습니다. 설정에서 백업 후 불필요한 에셋을 정리해 주세요.', 'error', 4200);
    return false;
  }
}

export function getStorageUsageKB() {
  let totalChars = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith('archetypes_')) continue;
      const v = localStorage.getItem(k) || '';
      totalChars += k.length + v.length;
    }
  } catch (_) {}
  return Math.round((totalChars * 2) / 1024);
}

export function exportFullBackup() {
  const data = {};
  for (const k of BACKUP_KEYS) {
    const val = localStorage.getItem(k);
    if (val !== null) data[k] = val;
  }
  const payload = {
    app: 'ARCHETYPES',
    version: 1,
    exportedAt: new Date().toISOString(),
    data,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  a.href = url;
  a.download = `archetypes_backup_${stamp}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('전체 데이터 백업 파일이 다운로드되었습니다.', 'success');
}

export async function importFullBackup(file) {
  if (!file) return false;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!parsed || parsed.app !== 'ARCHETYPES' || typeof parsed.data !== 'object') {
      showToast('올바른 ARCHETYPES 백업 파일이 아닙니다.', 'error');
      return false;
    }
    let count = 0;
    for (const k of BACKUP_KEYS) {
      if (typeof parsed.data[k] === 'string') {
        if (safeSetItem(k, parsed.data[k])) count++;
      }
    }
    showToast(`백업 복원 완료 (${count}개 항목). 페이지를 새로고침합니다...`, 'success', 2000);
    setTimeout(() => window.location.reload(), 1200);
    return true;
  } catch (err) {
    console.warn('[Backup Import Error]', err);
    showToast('백업 파일을 읽는 중 오류가 발생했습니다.', 'error');
    return false;
  }
}
