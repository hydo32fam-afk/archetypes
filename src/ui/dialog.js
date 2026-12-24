/**
 * Custom Monochrome In-App Dialogs (Replaces browser window.confirm / window.prompt)
 * Zero native browser popups ("127.0.0.1:8765의 메시지" eliminated!)
 */

function createBackdrop() {
  const bd = document.createElement('div');
  bd.className = 'modal-backdrop';
  bd.style.zIndex = '99000';
  return bd;
}

export function appConfirm(message, { okText = '확인', cancelText = '취소' } = {}) {
  return new Promise((resolve) => {
    const bd = createBackdrop();
    bd.innerHTML = `
      <div class="modal-panel" style="width:min(92vw,380px);display:flex;flex-direction:column;gap:16px;">
        <div style="font-size:11px;letter-spacing:0.12em;color:#8a8a93;font-family:monospace;">CONFIRM</div>
        <div style="font-size:14px;line-height:1.5;color:#f4f4f8;white-space:pre-line;"></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="mini-btn dlg-cancel">${cancelText}</button>
          <button type="button" class="mini-btn dlg-ok" style="background:#ffffff;color:#070709;border-color:#ffffff;font-weight:700;">${okText}</button>
        </div>
      </div>
    `;
    bd.querySelector('div > div:nth-child(2)').textContent = String(message || '');
    const done = (val) => { bd.remove(); resolve(val); };
    bd.querySelector('.dlg-cancel').addEventListener('click', () => done(false));
    bd.querySelector('.dlg-ok').addEventListener('click', () => done(true));
    bd.addEventListener('click', (e) => { if (e.target === bd) done(false); });
    document.body.appendChild(bd);
    bd.querySelector('.dlg-ok').focus();
  });
}

export function appPrompt(message, defaultValue = '', { okText = '확인', cancelText = '취소' } = {}) {
  return new Promise((resolve) => {
    const bd = createBackdrop();
    bd.innerHTML = `
      <div class="modal-panel" style="width:min(92vw,400px);display:flex;flex-direction:column;gap:14px;">
        <div style="font-size:11px;letter-spacing:0.12em;color:#8a8a93;font-family:monospace;">INPUT</div>
        <div style="font-size:13px;line-height:1.5;color:#f4f4f8;"></div>
        <input type="text" class="dlg-input" style="width:100%;padding:8px 10px;background:#0b0b10;border:1px solid #3a3a45;color:#ffffff;font-size:13px;" />
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="mini-btn dlg-cancel">${cancelText}</button>
          <button type="button" class="mini-btn dlg-ok" style="background:#ffffff;color:#070709;border-color:#ffffff;font-weight:700;">${okText}</button>
        </div>
      </div>
    `;
    bd.querySelector('div > div:nth-child(2)').textContent = String(message || '');
    const inp = bd.querySelector('.dlg-input');
    inp.value = defaultValue || '';
    const done = (val) => { bd.remove(); resolve(val); };
    bd.querySelector('.dlg-cancel').addEventListener('click', () => done(null));
    bd.querySelector('.dlg-ok').addEventListener('click', () => done(inp.value));
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') done(inp.value);
      if (e.key === 'Escape') done(null);
    });
    bd.addEventListener('click', (e) => { if (e.target === bd) done(null); });
    document.body.appendChild(bd);
    inp.focus();
    inp.select();
  });
}
