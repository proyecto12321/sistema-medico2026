/* ════════════════════════════════════════════════════
   CONSULTORIO MÉDICO — LÓGICA PRINCIPAL
   Archivo: js/app.js
════════════════════════════════════════════════════ */

'use strict';

/* ═══════════════════════════════
   CONSTANTES
═══════════════════════════════ */
const DOCTOR_DEFAULT = {
  nombre: 'Dr. Carlos Andrés Mendoza Rojas',
  cmp: 'CMP 097966',
  ruc: '10467573581',
  especialidad: 'Médico General',
  tel: '',
  email: '',
  dir: 'Consultorio Médico — Lima, Perú',
  firma: 'Dr. Carlos Andrés Mendoza Rojas — CMP 097966 — Médico General'
};

const COLORS = [
  '#2563EB','#059669','#D97706','#DC2626','#7C3AED',
  '#DB2777','#0891B2','#0D9488','#4f46e5','#ea580c'
];

const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio',
               'Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];

const SEVI = {
  leve:     'b-leve 🟢 Leve',
  moderado: 'b-moderado 🟡 Moderado',
  grave:    'b-grave 🟠 Grave',
  critico:  'b-critico 🔴 Crítico'
};

// Opciones de indicaciones para medicamentos
const IND_OPTIONS = [
  'Antes de los alimentos',
  'Con los alimentos',
  'Después de los alimentos',
  'En ayunas',
  'Al acostarse',
  'Al despertar',
  'Con bastante agua',
  'Sin masticar'
];

// Vías de administración
const VIA_OPTIONS = [
  { label: 'Oral (V.O.)', val: 'V.O.' },
  { label: 'Inyectable (I.M.)', val: 'I.M.' },
  { label: 'Intravenoso (I.V.)', val: 'I.V.' },
  { label: 'Tópico', val: 'Tópico' },
  { label: 'Sublingual', val: 'Sublingual' },
  { label: 'Inhalado', val: 'Inhalado' },
  { label: 'Ocular', val: 'Ocular' }
];

// Google Meet: letras para generar código
const MEET_CHARS = 'abcdefghijklmnopqrstuvwxyz';

/* ═══════════════════════════════
   ESTADO GLOBAL
═══════════════════════════════ */
let S = loadState();
let currentPacId     = null;
let sevSelected      = 'leve';
let atenderPacId     = null;
let medsConsulta     = [];
let atencionTipo     = 'sincita';
let finPeriodo       = 'dia';
let recPeriodo       = 'dia';
let boletaPeriodo    = 'dia';
let boletaActualId   = null;
let consultaInicioHora = null;
let pacPage          = 0;
let autoSaveTimer    = null;
let cloudSyncTimer   = null;
let lastSyncOk       = false;
let meetLinkActual   = '';

/* ═══════════════════════════════
   STORAGE
═══════════════════════════════ */
function loadState() {
  const DEFAULT = {
    loggedIn: false,
    doctor: { ...DOCTOR_DEFAULT },
    pacientes: [],
    papelera: [],
    historial: [],
    recetas: [],
    citas: [],
    cobros: [],
    boletas: [],
    actividad: [],
    boletaSeq: 1,
    cloudKey: '',
    cloudBin: ''
  };
  try {
    const raw = localStorage.getItem('mendoza_clinic_v4');
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT, ...parsed,
        doctor: { ...DEFAULT.doctor, ...(parsed.doctor || {}) },
        pacientes:  Array.isArray(parsed.pacientes)  ? parsed.pacientes  : [],
        papelera:   Array.isArray(parsed.papelera)   ? parsed.papelera   : [],
        historial:  Array.isArray(parsed.historial)  ? parsed.historial  : [],
        recetas:    Array.isArray(parsed.recetas)    ? parsed.recetas    : [],
        citas:      Array.isArray(parsed.citas)      ? parsed.citas      : [],
        cobros:     Array.isArray(parsed.cobros)     ? parsed.cobros     : [],
        boletas:    Array.isArray(parsed.boletas)    ? parsed.boletas    : [],
        actividad:  Array.isArray(parsed.actividad)  ? parsed.actividad  : [],
      };
    }
  } catch (e) { console.warn('Estado corrupto:', e); }
  return DEFAULT;
}

function save() {
  localStorage.setItem('mendoza_clinic_v4', JSON.stringify(S));
  triggerAutoSave();
}

function triggerAutoSave() {
  const badge = document.getElementById('autosave-badge');
  if (badge) {
    badge.classList.add('saving');
    badge.innerHTML = '<i class="fas fa-circle-notch fa-spin" style="font-size:8px"></i> Guardando...';
  }
  clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(() => {
    if (badge) {
      badge.classList.remove('saving');
      badge.innerHTML = '<i class="fas fa-check" style="font-size:8px"></i> Guardado automático';
    }
    if (S.cloudKey && S.cloudBin) syncToCloud();
  }, 800);
}

/* ═══════════════════════════════
   GOOGLE MEET — GENERADOR DE LINKS
═══════════════════════════════ */
function generarMeetLink() {
  const seg = (n) => Array.from({length: n}, () => MEET_CHARS[Math.floor(Math.random() * MEET_CHARS.length)]).join('');
  return `https://meet.google.com/${seg(3)}-${seg(4)}-${seg(3)}`;
}

function copiarMeetLink() {
  const url = document.getElementById('meet-link-url')?.textContent;
  if (!url || url === '—') return;
  navigator.clipboard.writeText(url).then(() => toast('Enlace copiado al portapapeles', 'success'));
}

/* ═══════════════════════════════
   CLOUD — JSONBIN
═══════════════════════════════ */
async function syncToCloud() {
  if (!S.cloudKey || !S.cloudBin) return false;
  updateCloudUI('syncing');
  try {
    const r = await fetch(`https://api.jsonbin.io/v3/b/${S.cloudBin}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Master-Key': S.cloudKey,
        'X-Bin-Versioning': 'false'
      },
      body: JSON.stringify(S)
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    lastSyncOk = true;
    updateCloudUI('ok');
    return true;
  } catch (e) {
    lastSyncOk = false;
    updateCloudUI('err');
    return false;
  }
}

async function loadFromCloud() {
  if (!S.cloudKey || !S.cloudBin) return false;
  updateCloudUI('syncing');
  try {
    const r = await fetch(`https://api.jsonbin.io/v3/b/${S.cloudBin}/latest`, {
      headers: { 'X-Master-Key': S.cloudKey }
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    const remote = j.record;
    if (remote && remote.pacientes) {
      const key = S.cloudKey, bin = S.cloudBin;
      S = remote;
      S.cloudKey = key;
      S.cloudBin = bin;
      localStorage.setItem('mendoza_clinic_v4', JSON.stringify(S));
    }
    lastSyncOk = true;
    updateCloudUI('ok');
    return true;
  } catch (e) {
    lastSyncOk = false;
    updateCloudUI('err');
    return false;
  }
}

function updateCloudUI(state) {
  const states = {
    ok:      { dot: 'ok',      lbl: 'Sincronizado',    btnClass: 'ok',      btnLbl: 'Nube ✓',      status: '✓ Conectado y sincronizado' },
    err:     { dot: 'err',     lbl: 'Error sync',      btnClass: 'err',     btnLbl: 'Error',       status: '✗ Error — verifica API Key y BIN ID' },
    syncing: { dot: 'syncing', lbl: 'Sincronizando...', btnClass: 'syncing', btnLbl: 'Syncing...', status: '⟳ Sincronizando...' },
    local:   { dot: '',        lbl: 'Local',           btnClass: '',        btnLbl: 'Local',       status: 'Sin conexión configurada' }
  };
  const st = states[state] || states.local;
  const set = (id, val, prop = 'textContent') => { const el = document.getElementById(id); if (el) el[prop] = val; };
  const dot = document.getElementById('sync-dot');
  if (dot) dot.className = 'sync-dot ' + (st.dot || '');
  set('sync-label', st.lbl);
  const btn = document.getElementById('cloud-btn');
  if (btn) btn.className = 'cloud-btn ' + (st.btnClass || '');
  set('cloud-btn-label', st.btnLbl);
  set('cloud-status-lbl', st.status);
}

async function conectarJSONBin() {
  const key = document.getElementById('cfg-jsonbin-key').value.trim();
  const bin = document.getElementById('cfg-jsonbin-bin').value.trim();
  if (!key || !bin) { toast('Ingresa tu API Key y BIN ID', 'error'); return; }
  S.cloudKey = key; S.cloudBin = bin;
  localStorage.setItem('mendoza_clinic_v4', JSON.stringify(S));
  toast('Conectando...', 'info');
  const ok = await loadFromCloud();
  if (ok) {
    toast('¡Conectado! Datos cargados desde la nube', 'success');
    refreshAllViews();
    startCloudAutoSync();
  } else {
    const pushed = await syncToCloud();
    if (pushed) { toast('Conectado y datos subidos a la nube', 'success'); startCloudAutoSync(); }
    else toast('Error de conexión — verifica los datos', 'error');
  }
}

function desconectarJSONBin() {
  S.cloudKey = ''; S.cloudBin = ''; save();
  updateCloudUI('local');
  if (cloudSyncTimer) { clearInterval(cloudSyncTimer); cloudSyncTimer = null; }
  toast('Desconectado de la nube', 'warn');
}

async function syncNow() {
  if (!S.cloudKey || !S.cloudBin) { toast('No hay base de datos configurada. Ve a Configuración', 'warn'); return; }
  toast('Sincronizando...', 'info');
  const ok = await syncToCloud();
  toast(ok ? 'Sincronizado correctamente' : 'Error al sincronizar', ok ? 'success' : 'error');
}

function startCloudAutoSync() {
  if (cloudSyncTimer) clearInterval(cloudSyncTimer);
  if (S.cloudKey && S.cloudBin) {
    cloudSyncTimer = setInterval(() => { if (S.cloudKey && S.cloudBin) syncToCloud(); }, 30000);
  }
}

/* ═══════════════════════════════
   AUTENTICACIÓN
═══════════════════════════════ */
function doLogin() {
  const u = document.getElementById('login-user').value.trim().toLowerCase();
  const p = document.getElementById('login-pass').value.trim();
  if ((u === 'mendoza' || u.includes('mendoza')) && p === '1234') {
    S.loggedIn = true; save();
    document.getElementById('login-screen').style.display = 'none';
    document.getElementById('app').style.display = 'flex';
    initApp();
  } else {
    const el = document.getElementById('login-err');
    el.style.display = 'flex';
    setTimeout(() => el.style.display = 'none', 3000);
  }
}

function doLogout() { S.loggedIn = false; save(); location.reload(); }

/* ═══════════════════════════════
   INICIALIZACIÓN
═══════════════════════════════ */
function initApp() {
  updateClock();
  setInterval(updateClock, 1000);
  updateDoctorUI();
  loadConfig();
  updateDashboard();
  renderPacientes();
  renderCitas();
  renderPapelera();
  updateTrashBadge();
  filtrarRecetas('dia', null);
  filtrarFinanzas('dia', null);
  filtrarBoletas('dia', null);
  updateReportes();
  const today = new Date().toISOString().split('T')[0];
  const mcf = document.getElementById('mcit-fecha');
  if (mcf) mcf.value = today;
  if (S.cloudKey && S.cloudBin) { updateCloudUI('ok'); startCloudAutoSync(); }
  else updateCloudUI('local');
  if (S.cloudKey) document.getElementById('cfg-jsonbin-key').value = S.cloudKey;
  if (S.cloudBin) document.getElementById('cfg-jsonbin-bin').value = S.cloudBin;

  // Escuchar cambio tipo cita para previsualizar meet
  const tipoCita = document.getElementById('mcit-tipo');
  if (tipoCita) tipoCita.addEventListener('change', previewMeetLink);

  // Cerrar modales al hacer click fuera
  document.querySelectorAll('.modal-overlay').forEach(m =>
    m.addEventListener('click', function(e) { if (e.target === this) this.classList.remove('open'); })
  );
}

function refreshAllViews() {
  updateDashboard(); renderPacientes(); renderCitas(); renderPapelera(); updateTrashBadge();
  filtrarRecetas(recPeriodo, null); filtrarFinanzas(finPeriodo, null);
  filtrarBoletas(boletaPeriodo, null); updateReportes(); updateDoctorUI(); loadConfig();
}

function updateClock() {
  const now = new Date();
  const clockEl = document.getElementById('clock');
  const dateEl  = document.getElementById('clock-date');
  if (clockEl) clockEl.textContent = now.toLocaleTimeString('es-PE');
  if (dateEl)  dateEl.textContent  = now.toLocaleDateString('es-PE', { day: '2-digit', month: 'short' });
  const lbl = document.getElementById('consulta-hora-lbl');
  if (lbl && document.getElementById('consulta-panel')?.style.display !== 'none') {
    lbl.textContent = now.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
  }
}

function updateDoctorUI() {
  const d = S.doctor;
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  set('sb-name', d.nombre);
  set('sb-spec', d.especialidad);
  set('sb-avatar', initials(d.nombre));
  const clinicName = d.nombre.replace(/^Dr\.?\s*/i, '').split(' ')[0];
  set('sb-clinic-name', 'Dr. ' + clinicName);
  set('dash-date', 'Hoy, ' + new Date().toLocaleDateString('es-PE', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }));
  set('login-doc-name', d.nombre);
  set('login-doc-info', d.especialidad + ' · ' + d.cmp);
}

function initials(n) {
  return n.replace(/^Dr\.?\s*/i, '').split(' ').filter(Boolean).map(w => w[0]).join('').toUpperCase().slice(0, 2) || 'DR';
}

function loadConfig() {
  const d = S.doctor;
  const fields = { 'cfg-nombre': 'nombre', 'cfg-cmp': 'cmp', 'cfg-ruc': 'ruc',
                   'cfg-spec': 'especialidad', 'cfg-tel': 'tel', 'cfg-email': 'email',
                   'cfg-dir': 'dir', 'cfg-firma': 'firma' };
  Object.entries(fields).forEach(([id, key]) => {
    const el = document.getElementById(id);
    if (el) el.value = d[key] || '';
  });
}

/* ═══════════════════════════════
   NAVEGACIÓN
═══════════════════════════════ */
function gotoPage(id) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.sb-item').forEach(n => n.classList.remove('active'));
  document.getElementById('page-' + id)?.classList.add('active');
  document.querySelector(`.sb-item[onclick="gotoPage('${id}')"]`)?.classList.add('active');
  const titles = {
    dashboard: 'Dashboard', atender: 'Atender Paciente', pacientes: 'Pacientes',
    citas: 'Agenda y Citas', historial: 'Historiales Clínicos', recetas: 'Recetas',
    boletas: 'Boletas de Venta', finanzas: 'Caja y Finanzas', reportes: 'Reportes',
    papelera: 'Papelera', configuracion: 'Configuración', detalle: 'Detalle del paciente'
  };
  document.getElementById('header-title').textContent = titles[id] || '';
  if (id === 'reportes')    updateReportes();
  if (id === 'dashboard')   updateDashboard();
  if (id === 'finanzas')    { filtrarFinanzas(finPeriodo, null); updateFinStats(); }
  if (id === 'recetas')     filtrarRecetas(recPeriodo, null);
  if (id === 'boletas')     filtrarBoletas(boletaPeriodo, null);
  if (id === 'historial')   renderHistorialGlobal();
  if (id === 'pacientes')   renderPacientes();
  closeSidebar();
}

function openSidebar()  { document.getElementById('sidebar').classList.add('open'); document.getElementById('overlay').classList.add('open'); }
function closeSidebar() { document.getElementById('sidebar').classList.remove('open'); document.getElementById('overlay').classList.remove('open'); }
function openModal(id)  { document.getElementById(id).classList.add('open'); if (id === 'modal-cita') populatePacSel(); }
function closeModal(id) { document.getElementById(id).classList.remove('open'); }

function switchTab(el, panelId) {
  el.closest('.tabs').querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  el.classList.add('active');
  document.getElementById('page-detalle').querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
  document.getElementById(panelId)?.classList.add('active');
  if (panelId === 'tab-bol') renderBoletasPac();
}

/* ═══════════════════════════════
   TOAST
═══════════════════════════════ */
function toast(msg, type = 'success') {
  const t = document.getElementById('toast');
  document.getElementById('toast-msg').textContent = msg;
  t.className = 'toast ' + type;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3400);
}

/* ═══════════════════════════════
   DASHBOARD
═══════════════════════════════ */
function updateDashboard() {
  const today = new Date().toISOString().split('T')[0];
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  set('st-total', S.pacientes.length.toLocaleString('es-PE'));
  set('st-hoy', S.historial.filter(h => h.fecha === today).length);
  set('st-citas', S.citas.filter(c => c.fecha === today).length);
  const ingrHoy = S.cobros.filter(c => c.fecha === today).reduce((a, c) => a + (parseFloat(c.monto) || 0), 0);
  set('st-ingreso', 'S/ ' + ingrHoy.toFixed(2));
  set('st-boletas', S.boletas.filter(b => b.fecha === today).length);
  renderActivity();
  renderDiagChart();
  renderSevChart();
}

function addAct(text, color = 'blue') {
  S.actividad.unshift({ text, color, time: new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }) });
  S.actividad = S.actividad.slice(0, 20);
  save();
  renderActivity();
}

function renderActivity() {
  const el = document.getElementById('activity-list');
  if (!el) return;
  if (!S.actividad.length) {
    el.innerHTML = '<div class="empty"><i class="fas fa-history"></i><h3>Sin actividad</h3><p>Las acciones aparecerán aquí</p></div>';
    return;
  }
  const colorMap = { blue: 'var(--brand2)', green: 'var(--green)', amber: 'var(--amber)', teal: 'var(--teal)', red: 'var(--red)' };
  el.innerHTML = S.actividad.map(a => `
    <div style="display:flex;align-items:flex-start;gap:10px;padding:9px 0;border-bottom:1px solid var(--slate-100)">
      <div style="width:8px;height:8px;border-radius:50%;background:${colorMap[a.color] || 'var(--slate-400)'};margin-top:5px;flex-shrink:0"></div>
      <div style="font-size:12px;color:var(--slate-700);flex:1;line-height:1.5">${a.text}</div>
      <div style="font-size:10px;color:var(--slate-400);white-space:nowrap;font-family:'JetBrains Mono',monospace">${a.time}</div>
    </div>`).join('');
}

function renderDiagChart() {
  const freq = {};
  S.historial.forEach(h => { if (h.diagnostico) freq[h.diagnostico] = (freq[h.diagnostico] || 0) + 1; });
  const sorted = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const el = document.getElementById('diag-chart');
  if (!el) return;
  if (!sorted.length) { el.innerHTML = '<p style="font-size:12px;color:var(--slate-400)">Sin datos</p>'; return; }
  const max = sorted[0][1];
  el.innerHTML = sorted.map(([k, v]) =>
    `<div class="bar-row">
      <div class="bar-lbl" title="${k}">${k.slice(0, 15)}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.round(v / max * 100)}%"></div></div>
      <div class="bar-val">${v}</div>
    </div>`).join('');
}

function renderSevChart() {
  const cnt = { leve: 0, moderado: 0, grave: 0, critico: 0 };
  S.historial.forEach(h => { if (h.gravedad) cnt[h.gravedad] = (cnt[h.gravedad] || 0) + 1; });
  const total = Object.values(cnt).reduce((a, b) => a + b, 0);
  const el = document.getElementById('sev-chart');
  if (!el) return;
  if (!total) { el.innerHTML = '<p style="font-size:12px;color:var(--slate-400)">Sin datos</p>'; return; }
  el.innerHTML = `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
    ${[['leve','#16a34a','🟢'],['moderado','#ca8a04','🟡'],['grave','#ea580c','🟠'],['critico','#dc2626','🔴']].map(([k, c, e]) => `
    <div style="background:var(--slate-50);border-radius:10px;padding:12px;text-align:center;border:1.5px solid var(--slate-200)">
      <div style="font-size:20px">${e}</div>
      <div style="font-size:20px;font-weight:800;color:${c}">${cnt[k]}</div>
      <div style="font-size:10px;color:var(--slate-500);text-transform:capitalize;font-weight:600">${k}</div>
      <div class="progress-bar" style="margin-top:6px"><div class="progress-fill" style="width:${total ? Math.round(cnt[k] / total * 100) : 0}%"></div></div>
    </div>`).join('')}
  </div>`;
}

function limpiarDia() {
  if (!confirm('¿Limpiar la actividad del dashboard y datos del día de hoy? ¿Continuar?')) return;
  const today = new Date().toISOString().split('T')[0];
  S.actividad = [];
  S.historial = S.historial.filter(h => h.fecha !== today);
  S.citas = S.citas.filter(c => c.fecha !== today);
  S.cobros = S.cobros.filter(c => c.fecha !== today);
  S.boletas = S.boletas.filter(b => b.fecha !== today);
  save(); updateDashboard(); toast('Día actual limpiado', 'warn');
}

/* ═══════════════════════════════
   ATENDER PACIENTE
═══════════════════════════════ */
function iniciarAtencion(tipo) {
  atencionTipo = tipo;
  document.getElementById('atender-panel').style.display = 'block';
  document.getElementById('consulta-panel').style.display = 'none';
  const tipLabels = {
    sincita: 'Buscar o registrar paciente — Urgente',
    concita: 'Buscar paciente con cita',
    virtual: 'Consulta virtual — Buscar paciente'
  };
  document.getElementById('atender-tipo-lbl').textContent = tipLabels[tipo] || 'Buscar paciente';
  document.getElementById('atender-search').value = '';
  document.getElementById('atender-results').innerHTML = '';
  document.getElementById('form-rapido').style.display = 'none';
  atenderPacId = null; medsConsulta = []; resetConsultaForm();
}

function buscarParaAtender(q) {
  const el = document.getElementById('atender-results');
  if (!q.trim()) { el.innerHTML = ''; return; }
  const res = S.pacientes
    .filter(p => (p.nombres + ' ' + p.apellidos + (p.dni || '')).toLowerCase().includes(q.toLowerCase()))
    .slice(0, 8);
  if (!res.length) {
    el.innerHTML = '<p style="font-size:12px;color:var(--slate-500);margin-top:8px">No se encontraron pacientes.</p>';
    return;
  }
  el.innerHTML = res.map(p => `
    <div class="pac-item" onclick="seleccionarParaAtender('${p.id}')">
      <div class="pac-av" style="background:${pacColor(p.id)}">${initials(p.nombres + ' ' + p.apellidos)}</div>
      <div class="pac-info">
        <h4>${p.nombres} ${p.apellidos}</h4>
        <p>DNI: ${p.dni || '—'} · ${p.edad ? p.edad + ' años' : ''}</p>
      </div>
      <button class="btn btn-primary btn-sm" onclick="event.stopPropagation();seleccionarParaAtender('${p.id}')">
        <i class="fas fa-user-check"></i> Seleccionar
      </button>
    </div>`).join('');
}

function seleccionarParaAtender(id) {
  atenderPacId = id;
  const p = S.pacientes.find(x => x.id === id);
  document.getElementById('atender-results').innerHTML = '';
  document.getElementById('atender-search').value = '';
  document.getElementById('pac-sel-lbl').textContent = p.nombres + ' ' + p.apellidos;

  const now = new Date(); consultaInicioHora = now;
  document.getElementById('consulta-fecha-lbl').textContent =
    now.toLocaleDateString('es-PE', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  document.getElementById('consulta-hora-lbl').textContent =
    now.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });

  // Tipo badge
  const badge = document.getElementById('tipo-consulta-badge');
  const badgeMap = {
    sincita: '<span class="badge b-grave">⚡ Sin cita</span>',
    concita: '<span class="badge b-blue">📅 Con cita</span>',
    virtual: '<span class="badge b-virtual">📹 Virtual</span>'
  };
  if (badge) badge.innerHTML = badgeMap[atencionTipo] || '';

  // Meet link para consulta virtual
  const meetPanel = document.getElementById('virtual-meet-panel');
  if (atencionTipo === 'virtual') {
    meetLinkActual = generarMeetLink();
    document.getElementById('meet-link-url').textContent = meetLinkActual;
    document.getElementById('meet-link-open').href = meetLinkActual;
    if (meetPanel) meetPanel.style.display = 'block';
  } else {
    meetLinkActual = '';
    if (meetPanel) meetPanel.style.display = 'none';
  }

  document.getElementById('consulta-panel').style.display = 'block';
  document.getElementById('form-rapido').style.display = 'none';
  medsConsulta = []; renderMeds();
  document.getElementById('consulta-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function mostrarFormRapido() {
  const fr = document.getElementById('form-rapido');
  fr.style.display = fr.style.display === 'none' ? 'block' : 'none';
}

function registrarRapido() {
  const nom = document.getElementById('rp-nom').value.trim();
  const ape = document.getElementById('rp-ape').value.trim();
  if (!nom || !ape) { toast('Nombre y apellido requeridos', 'error'); return; }
  const p = {
    id: Date.now() + '_' + Math.random().toString(36).slice(2, 7),
    nombres: nom, apellidos: ape,
    dni: document.getElementById('rp-dni').value,
    edad: document.getElementById('rp-edad').value,
    sexo: document.getElementById('rp-sex').value,
    telefono: document.getElementById('rp-tel').value,
    creado: new Date().toISOString()
  };
  S.pacientes.unshift(p); save();
  addAct(`Nuevo paciente <strong>${nom} ${ape}</strong> registrado`, 'green');
  seleccionarParaAtender(p.id);
  document.getElementById('form-rapido').style.display = 'none';
  toast('Paciente registrado');
}

/* ── IMC ── */
function calcIMC() {
  const peso  = parseFloat(document.getElementById('v-peso').value);
  const talla = parseFloat(document.getElementById('v-talla').value);
  const imcEl = document.getElementById('v-imc');
  const catEl = document.getElementById('v-imc-cat');
  if (peso && talla) {
    const imc = peso / (talla * talla);
    let cat = 'Normal', col = 'var(--green)';
    if (imc < 18.5)      { cat = 'Bajo peso'; col = 'var(--amber)'; }
    else if (imc < 25)   { cat = 'Normal';    col = 'var(--green)'; }
    else if (imc < 30)   { cat = 'Sobrepeso'; col = 'var(--amber)'; }
    else                 { cat = 'Obesidad';  col = 'var(--red)';   }
    imcEl.value = imc.toFixed(1);
    imcEl.style.color = col;
    catEl.textContent = cat; catEl.style.color = col;
  } else {
    imcEl.value = ''; catEl.textContent = 'kg/m²'; catEl.style.color = '';
  }
}

/* ── GRAVEDAD ── */
function selSev(el, v) {
  sevSelected = v;
  document.getElementById('c-sev').value = v;
  document.querySelectorAll('.sev-opt').forEach(o => o.className = 'sev-opt');
  el.classList.add('sel-' + v);
}

/* ═══════════════════════════════
   MEDICAMENTOS — MEJORADO
═══════════════════════════════ */
function agregarMed() {
  medsConsulta.push({ med: '', dosis: '', freq: '', dur: '', ind: '', via: 'V.O.', inds: [] });
  renderMeds();
}

function renderMeds() {
  const el = document.getElementById('meds-list');
  if (!medsConsulta.length) {
    el.innerHTML = '<p style="font-size:12px;color:var(--slate-400)">Ningún medicamento. Usa el botón "+" para agregar.</p>';
    return;
  }
  el.innerHTML = medsConsulta.map((m, i) => `
    <div class="med-block">
      <div class="med-header">
        <span class="med-num">💊 Medicamento ${i + 1}</span>
        <button class="btn btn-icon btn-xs" style="background:var(--red-l);color:var(--red)" onclick="quitarMed(${i})">
          <i class="fas fa-times"></i>
        </button>
      </div>

      <div class="fgrid" style="gap:10px;margin-bottom:10px">
        <div class="fg full">
          <label>Nombre del medicamento *</label>
          <input type="text" placeholder="Ej: Paracetamol 500mg tableta"
                 value="${m.med}" oninput="medsConsulta[${i}].med=this.value">
        </div>
        <div class="fg">
          <label>Dosis por toma</label>
          <input type="text" placeholder="Ej: 1 tableta, 5ml, 1 ampolla"
                 value="${m.dosis}" oninput="medsConsulta[${i}].dosis=this.value">
        </div>
        <div class="fg">
          <label>Frecuencia</label>
          <input type="text" placeholder="Ej: cada 8 horas, 3 veces al día"
                 value="${m.freq}" oninput="medsConsulta[${i}].freq=this.value">
        </div>
        <div class="fg">
          <label>Duración del tratamiento</label>
          <input type="text" placeholder="Ej: 5 días, 2 semanas, 1 mes"
                 value="${m.dur}" oninput="medsConsulta[${i}].dur=this.value">
        </div>
        <div class="fg">
          <label>Vía de administración</label>
          <div class="via-grid">
            ${VIA_OPTIONS.map(v => `
              <div class="via-opt ${m.via === v.val ? 'sel' : ''}"
                   onclick="selVia(${i},'${v.val}',this)">
                ${v.label}
              </div>`).join('')}
          </div>
        </div>
      </div>

      <div>
        <label style="font-size:10px;font-weight:700;color:var(--slate-500);text-transform:uppercase;letter-spacing:.06em;display:block;margin-bottom:6px">
          Indicaciones de toma (elige una o más)
        </label>
        <div class="ind-options">
          ${IND_OPTIONS.map(opt => `
            <div class="ind-chip ${(m.inds || []).includes(opt) ? 'sel' : ''}"
                 onclick="toggleInd(${i},'${opt}',this)">
              ${opt}
            </div>`).join('')}
        </div>
        <div class="fg" style="margin-top:6px">
          <input type="text" placeholder="O escribe indicaciones adicionales..."
                 value="${m.ind}" oninput="medsConsulta[${i}].ind=this.value"
                 style="font-size:12px">
        </div>
      </div>

      <!-- Vista previa de cómo quedará en la receta -->
      <div style="margin-top:10px;padding:8px 12px;background:var(--brand-light);border-radius:8px;border-left:3px solid var(--brand2)">
        <div style="font-size:10px;font-weight:700;color:var(--brand);text-transform:uppercase;letter-spacing:.06em;margin-bottom:3px">
          📋 Cómo aparecerá en la receta:
        </div>
        <div id="med-preview-${i}" style="font-size:12px;color:var(--slate-700);line-height:1.6">
          ${buildMedPreview(m)}
        </div>
      </div>
    </div>`).join('');
}

function buildMedPreview(m) {
  const parts = [];
  if (m.med)   parts.push(`<strong>${m.med}</strong>`);
  if (m.dosis) parts.push(m.dosis);
  if (m.via)   parts.push(m.via);
  if (m.freq)  parts.push(`cada ${m.freq}`);
  if (m.dur)   parts.push(`por ${m.dur}`);
  const indText = [...(m.inds || []), m.ind].filter(Boolean).join(', ');
  if (indText)  parts.push(`· <em>${indText}</em>`);
  return parts.length ? parts.join(' — ') : '<span style="color:var(--slate-400)">Completa los campos para ver la vista previa</span>';
}

function selVia(idx, via, el) {
  medsConsulta[idx].via = via;
  el.closest('.via-grid').querySelectorAll('.via-opt').forEach(o => o.classList.remove('sel'));
  el.classList.add('sel');
  updateMedPreview(idx);
}

function toggleInd(idx, opt, el) {
  const m = medsConsulta[idx];
  if (!m.inds) m.inds = [];
  if (m.inds.includes(opt)) {
    m.inds = m.inds.filter(i => i !== opt);
    el.classList.remove('sel');
  } else {
    m.inds.push(opt);
    el.classList.add('sel');
  }
  updateMedPreview(idx);
}

function updateMedPreview(idx) {
  const prev = document.getElementById('med-preview-' + idx);
  if (prev) prev.innerHTML = buildMedPreview(medsConsulta[idx]);
}

function quitarMed(i) { medsConsulta.splice(i, 1); renderMeds(); }

function resetConsultaForm() {
  ['c-motivo','c-relato','c-sint','c-diag','c-trat','c-obs','c-evol','c-prox',
   'v-pa','v-fc','v-sat','v-fr','v-temp','v-peso','v-talla','v-imc'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  const cp = document.getElementById('c-precio'); if (cp) cp.value = '0';
  const pago = document.getElementById('c-pago'); if (pago) pago.value = 'Efectivo';
  const pobs = document.getElementById('c-pago-obs'); if (pobs) pobs.value = '';
  document.getElementById('c-sev').value = 'leve';
  sevSelected = 'leve';
  document.querySelectorAll('.sev-opt').forEach(o => o.className = 'sev-opt');
  medsConsulta = [];
  const cat = document.getElementById('v-imc-cat');
  if (cat) { cat.textContent = 'kg/m²'; cat.style.color = ''; }
}

/* ═══════════════════════════════
   FINALIZAR CONSULTA
═══════════════════════════════ */
function finalizarConsulta(generarPDFCompleto, generarBoleta) {
  if (!atenderPacId) { toast('Selecciona un paciente', 'error'); return; }
  const motivo = document.getElementById('c-motivo').value.trim();
  const diag   = document.getElementById('c-diag').value.trim();
  if (!motivo || !diag) { toast('Motivo y diagnóstico son requeridos', 'error'); return; }

  const now    = consultaInicioHora || new Date();
  const today  = now.toISOString().split('T')[0];
  const hora   = now.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });

  const vitales = {
    pa: document.getElementById('v-pa').value,    fc:   document.getElementById('v-fc').value,
    sat: document.getElementById('v-sat').value,  fr:   document.getElementById('v-fr').value,
    temp: document.getElementById('v-temp').value, peso: document.getElementById('v-peso').value,
    talla: document.getElementById('v-talla').value, imc: document.getElementById('v-imc').value
  };

  const h = {
    id: Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    pacienteId: atenderPacId,
    fecha: today, hora, fechaHora: now.toISOString(),
    motivo, diagnostico: diag,
    relatoCronologico: document.getElementById('c-relato').value,
    sintomas: document.getElementById('c-sint').value,
    tratamiento: document.getElementById('c-trat').value,
    observaciones: document.getElementById('c-obs').value,
    evolucion: document.getElementById('c-evol').value,
    proximaCita: document.getElementById('c-prox').value,
    gravedad: sevSelected || 'leve',
    vitales, tipo: atencionTipo,
    meetLink: atencionTipo === 'virtual' ? meetLinkActual : ''
  };

  S.historial.push(h);

  // Guardar medicamentos en recetas
  const meds = [...medsConsulta];
  meds.forEach(m => {
    if ((m.med || '').trim()) {
      const indFull = [...(m.inds || []), m.ind].filter(Boolean).join(', ');
      S.recetas.push({
        id: Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        pacienteId: atenderPacId,
        fecha: today, hora,
        medicamento: m.med,
        dosis: m.dosis,
        frecuencia: m.freq,
        duracion: m.dur,
        via: m.via || 'V.O.',
        indicaciones: indFull
      });
    }
  });

  // Cobro
  const precio = parseFloat(document.getElementById('c-precio').value) || 0;
  let boletaId = null;
  if (precio > 0) {
    const cobroId = Date.now() + '';
    S.cobros.push({
      id: cobroId, pacienteId: atenderPacId,
      fecha: today, hora, monto: precio,
      tipoPago: document.getElementById('c-pago').value,
      obs: document.getElementById('c-pago-obs').value,
      histId: h.id
    });
    if (generarBoleta || generarPDFCompleto) {
      boletaId = 'B001-' + String(S.boletaSeq || 1).padStart(5, '0');
      S.boletaSeq = (S.boletaSeq || 1) + 1;
      S.boletas.push({
        id: boletaId, cobroId, pacienteId: atenderPacId,
        histId: h.id, fecha: today, hora, monto: precio,
        tipoPago: document.getElementById('c-pago').value,
        obs: document.getElementById('c-pago-obs').value,
        diagnostico: diag,
        tratamiento: document.getElementById('c-trat').value,
        vitales, meds: [...meds]
      });
      boletaActualId = boletaId;
    }
  }

  const p = S.pacientes.find(x => x.id === atenderPacId);
  const tipoLabel = atencionTipo === 'virtual' ? '📹 Virtual' : '📋 Presencial';
  addAct(`${tipoLabel}: <strong>${p?.nombres || ''} ${p?.apellidos || ''}</strong> — ${diag} [${hora}]`, 'blue');
  save();

  if (generarBoleta && !generarPDFCompleto && boletaId) mostrarBoletaModal(boletaId);
  if (generarPDFCompleto && boletaId) {
    const bol = S.boletas.find(b => b.id === boletaId);
    generarPDFCompletoPaciente(h, p, meds, precio, bol);
  }

  resetConsultaForm();
  document.getElementById('consulta-panel').style.display = 'none';
  document.getElementById('atender-panel').style.display = 'none';
  atenderPacId = null; consultaInicioHora = null; meetLinkActual = '';
  updateDashboard();
  toast('Consulta guardada exitosamente');
}

function finalizarConsultaConReceta() {
  if (!atenderPacId) { toast('Selecciona un paciente', 'error'); return; }
  if (!document.getElementById('c-motivo').value.trim() || !document.getElementById('c-diag').value.trim()) {
    toast('Motivo y diagnóstico requeridos', 'error'); return;
  }
  const medsCopy = [...medsConsulta];
  const pacId = atenderPacId;
  const diag = document.getElementById('c-diag').value.trim();
  const motivo = document.getElementById('c-motivo').value.trim();
  const prox = document.getElementById('c-prox').value;
  const trat = document.getElementById('c-trat').value;
  finalizarConsulta(false, false);
  setTimeout(() => {
    const p = S.pacientes.find(x => x.id === pacId);
    const fakeH = { diagnostico: diag, motivo, proximaCita: prox, tratamiento: trat, fecha: new Date().toISOString().split('T')[0] };
    generarPDFReceta(fakeH, p, medsCopy);
  }, 400);
}

function cancelarAtencion() {
  document.getElementById('atender-panel').style.display = 'none';
  document.getElementById('consulta-panel').style.display = 'none';
  atenderPacId = null; consultaInicioHora = null; meetLinkActual = '';
  resetConsultaForm();
}

function atenderDesdeDetalle() {
  if (!currentPacId) return;
  gotoPage('atender');
  atencionTipo = 'sincita';
  document.getElementById('atender-panel').style.display = 'block';
  document.getElementById('form-rapido').style.display = 'none';
  const p = S.pacientes.find(x => x.id === currentPacId);
  if (p) {
    document.getElementById('atender-search').value = p.nombres + ' ' + p.apellidos;
    buscarParaAtender(p.nombres + ' ' + p.apellidos);
  }
}

/* ═══════════════════════════════
   CITAS — con soporte virtual
═══════════════════════════════ */
function previewMeetLink() {
  const tipo = document.getElementById('mcit-tipo')?.value;
  const preview = document.getElementById('mcit-meet-preview');
  const urlEl = document.getElementById('mcit-meet-url');
  if (tipo === 'virtual') {
    if (preview) preview.style.display = 'block';
    if (urlEl) urlEl.textContent = '(Se generará al guardar)';
  } else {
    if (preview) preview.style.display = 'none';
  }
}

function populatePacSel() {
  const sel = document.getElementById('mcit-pac');
  sel.innerHTML = '<option value="">Seleccionar...</option>' +
    S.pacientes.map(p => `<option value="${p.id}"${p.id === currentPacId ? ' selected' : ''}>${p.nombres} ${p.apellidos}</option>`).join('');
  previewMeetLink();
}

function guardarCita() {
  const pacId = document.getElementById('mcit-pac').value;
  const fecha = document.getElementById('mcit-fecha').value;
  if (!pacId || !fecha) { toast('Paciente y fecha requeridos', 'error'); return; }
  const tipo = document.getElementById('mcit-tipo')?.value || 'presencial';
  const meetLink = tipo === 'virtual' ? generarMeetLink() : '';
  S.citas.push({
    id: Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    pacienteId: pacId, fecha,
    hora: document.getElementById('mcit-hora').value,
    tipo, meetLink,
    motivo: document.getElementById('mcit-motivo').value,
    notas: document.getElementById('mcit-notas').value
  });
  const p = S.pacientes.find(x => x.id === pacId);
  const tipoLabel = tipo === 'virtual' ? '📹 Virtual' : '📋 Presencial';
  addAct(`${tipoLabel}: <strong>${p?.nombres || ''} ${p?.apellidos || ''}</strong> el ${fecha}`, 'amber');
  save(); closeModal('modal-cita'); renderCitas(); renderCitDet(); updateDashboard();
  toast(tipo === 'virtual' ? '¡Cita virtual programada! Se generó el enlace Meet' : 'Cita programada');
}

function renderCitas() {
  const items = S.citas.sort((a, b) => a.fecha > b.fecha ? 1 : -1);
  const el = document.getElementById('citas-list');
  if (!items.length) { el.innerHTML = '<div class="empty"><i class="fas fa-calendar-alt"></i><h3>Sin citas</h3></div>'; return; }
  el.innerHTML = items.map(c => {
    const p = S.pacientes.find(x => x.id === c.pacienteId);
    const d = new Date(c.fecha + 'T00:00:00');
    const isVirtual = c.tipo === 'virtual';
    return `<div class="cita-item${isVirtual ? ' virtual' : ''}">
      <div class="cita-date${isVirtual ? ' virtual' : ''}">
        <div class="day">${d.getDate()}</div>
        <div class="mon">${d.toLocaleDateString('es-PE', {month:'short'})}</div>
      </div>
      <div class="cita-info">
        <h4>${p ? p.nombres + ' ' + p.apellidos : '—'}</h4>
        <p>${c.hora || '—'} · ${c.motivo || 'Sin motivo'}</p>
        ${isVirtual && c.meetLink ? `<a class="virtual-link" href="${c.meetLink}" target="_blank"><i class="fas fa-video"></i> ${c.meetLink}</a>` : ''}
        ${isVirtual ? '<span class="badge b-virtual" style="margin-top:4px">📹 Virtual</span>' : ''}
      </div>
      <button class="btn btn-icon btn-xs" style="background:var(--red-l);color:var(--red)" onclick="eliminarCita('${c.id}')">
        <i class="fas fa-times"></i>
      </button>
    </div>`;
  }).join('');
}

function renderCitDet() {
  if (!currentPacId) return;
  const items = S.citas.filter(c => c.pacienteId === currentPacId).sort((a, b) => a.fecha > b.fecha ? 1 : -1);
  const el = document.getElementById('citas-det-items');
  if (!items.length) { el.innerHTML = '<div class="empty"><i class="fas fa-calendar-check"></i><h3>Sin citas</h3></div>'; return; }
  el.innerHTML = items.map(c => {
    const d = new Date(c.fecha + 'T00:00:00');
    const isVirtual = c.tipo === 'virtual';
    return `<div class="cita-item${isVirtual ? ' virtual' : ''}">
      <div class="cita-date${isVirtual ? ' virtual' : ''}">
        <div class="day">${d.getDate()}</div>
        <div class="mon">${d.toLocaleDateString('es-PE', {month:'short'})}</div>
      </div>
      <div class="cita-info">
        <h4>${c.motivo || 'Consulta'}${isVirtual ? ' <span class="badge b-virtual">📹 Virtual</span>' : ''}</h4>
        <p>${c.hora || '—'}${c.notas ? ' · ' + c.notas : ''}</p>
        ${isVirtual && c.meetLink ? `<a class="virtual-link" href="${c.meetLink}" target="_blank"><i class="fas fa-video"></i> Unirse a Meet</a>` : ''}
      </div>
      <button class="btn btn-icon btn-xs" style="background:var(--red-l);color:var(--red)" onclick="eliminarCita('${c.id}')">
        <i class="fas fa-times"></i>
      </button>
    </div>`;
  }).join('');
}

function eliminarCita(id) {
  if (!confirm('¿Eliminar cita?')) return;
  S.citas = S.citas.filter(c => c.id !== id);
  save(); renderCitas(); renderCitDet(); updateDashboard(); toast('Cita eliminada', 'warn');
}

/* ═══════════════════════════════
   BOLETA MODAL
═══════════════════════════════ */
function mostrarBoletaModal(boletaId) {
  const bol = S.boletas.find(b => b.id === boletaId); if (!bol) return;
  boletaActualId = boletaId;
  const p = S.pacientes.find(x => x.id === bol.pacienteId);
  const d = S.doctor;
  const igv  = (bol.monto / 1.18 * 0.18);
  const base = (bol.monto / 1.18);
  document.getElementById('modal-boleta-content').innerHTML = `
    <div style="background:#f8fafc;border:2px solid var(--slate-200);border-radius:12px;padding:20px;font-size:13px">
      <div style="text-align:center;border-bottom:2px solid var(--brand);padding-bottom:14px;margin-bottom:14px">
        <div style="display:inline-block;background:var(--brand);color:#fff;font-size:10px;font-weight:800;padding:4px 16px;border-radius:4px;letter-spacing:.1em;margin-bottom:8px">BOLETA DE VENTA ELECTRÓNICA</div>
        <div style="font-size:11px;font-weight:700;color:var(--slate-500)">RUC: ${d.ruc || '—'}</div>
        <div style="font-size:11px;color:var(--slate-500)">N° ${bol.id}</div>
      </div>
      <div style="margin-bottom:12px;padding-bottom:12px;border-bottom:1px dashed var(--slate-300)">
        <div style="font-weight:800;font-size:14px;color:var(--brand);margin-bottom:3px">${d.nombre.toUpperCase()}</div>
        <div style="font-size:11px;color:var(--slate-600)">${d.especialidad} · ${d.cmp}</div>
        <div style="font-size:11px;color:var(--slate-600)">${d.dir || 'Lima, Perú'}</div>
      </div>
      <div style="background:var(--brand-light);border-radius:8px;padding:10px 12px;margin-bottom:12px">
        <table style="width:100%;font-size:11px;border-collapse:collapse">
          <tr><td style="color:var(--slate-500);padding:2px 0;width:130px">Paciente</td><td style="font-weight:700">${p ? p.nombres + ' ' + p.apellidos : '—'}</td></tr>
          <tr><td style="color:var(--slate-500);padding:2px 0">DNI</td><td style="font-weight:600">${p?.dni || '—'}</td></tr>
          <tr><td style="color:var(--slate-500);padding:2px 0">Fecha Emisión</td><td style="font-weight:600">${bol.fecha} ${bol.hora || ''}</td></tr>
          <tr><td style="color:var(--slate-500);padding:2px 0">Modalidad de Pago</td><td style="font-weight:600">${bol.tipoPago || 'Efectivo'}</td></tr>
          <tr><td style="color:var(--slate-500);padding:2px 0">Moneda</td><td style="font-weight:600">SOL</td></tr>
        </table>
      </div>
      <table style="width:100%;font-size:11px;border-collapse:collapse;margin-bottom:10px">
        <thead><tr style="background:var(--slate-100)">
          <th style="padding:7px 8px;text-align:left;font-size:10px;color:var(--slate-500);text-transform:uppercase;border-bottom:1px solid var(--slate-200)">Cód.</th>
          <th style="padding:7px 8px;text-align:left;font-size:10px;color:var(--slate-500);text-transform:uppercase;border-bottom:1px solid var(--slate-200)">Descripción</th>
          <th style="padding:7px 8px;text-align:right;font-size:10px;color:var(--slate-500);text-transform:uppercase;border-bottom:1px solid var(--slate-200)">Cant.</th>
          <th style="padding:7px 8px;text-align:right;font-size:10px;color:var(--slate-500);text-transform:uppercase;border-bottom:1px solid var(--slate-200)">Precio</th>
        </tr></thead>
        <tbody><tr>
          <td style="padding:8px;color:var(--slate-600)">331274</td>
          <td style="padding:8px;font-weight:600">Atención Médica<br><span style="font-size:10px;color:var(--slate-500);font-weight:400">${bol.diagnostico || ''}</span></td>
          <td style="padding:8px;text-align:right">1.00</td>
          <td style="padding:8px;text-align:right;font-weight:700">S/ ${parseFloat(bol.monto).toFixed(2)}</td>
        </tr></tbody>
      </table>
      <div style="border-top:2px solid var(--slate-200);padding-top:10px">
        <div style="display:flex;justify-content:space-between;font-size:11px;padding:2px 0"><span style="color:var(--slate-500)">Valor Venta Gravada</span><span>S/ ${base.toFixed(2)}</span></div>
        <div style="display:flex;justify-content:space-between;font-size:11px;padding:2px 0"><span style="color:var(--slate-500)">IGV (18%)</span><span>S/ ${igv.toFixed(2)}</span></div>
        <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:800;padding:6px 0;border-top:1px solid var(--slate-200);margin-top:4px;color:var(--brand)">
          <span>IMPORTE TOTAL</span><span>S/ ${parseFloat(bol.monto).toFixed(2)}</span>
        </div>
      </div>
      <div style="text-align:center;font-size:10px;font-weight:700;color:var(--slate-600);margin-top:8px;padding-top:8px;border-top:1px dashed var(--slate-300)">${montoALetras(bol.monto)}</div>
    </div>`;
  openModal('modal-boleta');
}

function imprimirBoletaActual() {
  if (!boletaActualId) return;
  const bol = S.boletas.find(b => b.id === boletaActualId); if (!bol) return;
  generarPDFBoleta(bol, S.pacientes.find(x => x.id === bol.pacienteId));
}

function montoALetras(monto) {
  const n = Math.floor(monto);
  const dec = Math.round((monto - n) * 100);
  const nums = ['','UN','DOS','TRES','CUATRO','CINCO','SEIS','SIETE','OCHO','NUEVE','DIEZ','ONCE','DOCE','TRECE','CATORCE','QUINCE','DIECISÉIS','DIECISIETE','DIECIOCHO','DIECINUEVE','VEINTE'];
  const tens = ['','','VEINTI','TREINTA','CUARENTA','CINCUENTA','SESENTA','SETENTA','OCHENTA','NOVENTA'];
  function conv(n) {
    if (n === 0) return 'CERO';
    if (n <= 20) return nums[n];
    if (n < 30) return 'VEINTI' + nums[n - 20];
    if (n < 100) return tens[Math.floor(n/10)] + (n%10 ? ' Y ' + nums[n%10] : '');
    if (n === 100) return 'CIEN';
    if (n < 200) return 'CIENTO ' + (n > 100 ? conv(n - 100) : '');
    const h = ['','CIEN','DOSCIENTOS','TRESCIENTOS','CUATROCIENTOS','QUINIENTOS','SEISCIENTOS','SETECIENTOS','OCHOCIENTOS','NOVECIENTOS'];
    return h[Math.floor(n/100)] + (n%100 ? ' ' + conv(n%100) : '');
  }
  return conv(n) + ' CON ' + String(dec).padStart(2, '0') + '/100 SOLES';
}

/* ═══════════════════════════════
   BOLETAS — PÁGINA
═══════════════════════════════ */
function filtrarBoletas(per, btn) {
  boletaPeriodo = per;
  if (btn) { document.querySelectorAll('#page-boletas .range-btn').forEach(b => b.classList.remove('active')); btn.classList.add('active'); }
  const bols = filtrarPorPeriodo(S.boletas, per).sort((a, b) => b.fecha > a.fecha ? 1 : -1);
  const el = document.getElementById('boletas-list');
  if (!bols.length) { el.innerHTML = '<div class="empty"><i class="fas fa-receipt"></i><h3>Sin boletas en este período</h3></div>'; return; }
  el.innerHTML = bols.map(b => {
    const p = S.pacientes.find(x => x.id === b.pacienteId);
    return `<div class="boleta-card" onclick="mostrarBoletaModal('${b.id}')">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <div>
          <div style="font-size:11px;font-weight:700;color:var(--teal);text-transform:uppercase;letter-spacing:.05em">📄 Boleta ${b.id}</div>
          <h4 style="font-size:14px;font-weight:800;color:var(--slate-900);margin-top:2px">${p ? p.nombres + ' ' + p.apellidos : '—'}</h4>
          <p style="font-size:11px;color:var(--slate-500);margin-top:2px">${b.fecha} ${b.hora || ''} · ${b.tipoPago} · ${b.diagnostico || ''}</p>
        </div>
        <div style="text-align:right">
          <div style="font-size:22px;font-weight:800;color:var(--green)">S/ ${parseFloat(b.monto).toFixed(2)}</div>
          <button class="btn btn-teal btn-xs" style="margin-top:6px" onclick="event.stopPropagation();imprimirBoleta('${b.id}')"><i class="fas fa-print"></i> PDF</button>
        </div>
      </div>
    </div>`;
  }).join('');
}

function imprimirBoleta(id) {
  const bol = S.boletas.find(b => b.id === id); if (!bol) return;
  generarPDFBoleta(bol, S.pacientes.find(x => x.id === bol.pacienteId));
}

function renderBoletasPac() {
  if (!currentPacId) return;
  const bols = S.boletas.filter(b => b.pacienteId === currentPacId).sort((a, b) => b.fecha > a.fecha ? 1 : -1);
  const el = document.getElementById('boletas-pac-items');
  if (!bols.length) { el.innerHTML = '<div class="empty"><i class="fas fa-receipt"></i><h3>Sin boletas</h3></div>'; return; }
  el.innerHTML = bols.map(b => `
    <div class="boleta-card" onclick="mostrarBoletaModal('${b.id}')">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <div>
          <div style="font-size:11px;font-weight:700;color:var(--teal)">📄 ${b.id}</div>
          <div style="font-size:13px;font-weight:700;color:var(--slate-900);margin-top:2px">${b.fecha} ${b.hora || ''}</div>
          <div style="font-size:11px;color:var(--slate-500)">${b.diagnostico || 'Atención médica'} · ${b.tipoPago}</div>
        </div>
        <div style="text-align:right">
          <div style="font-size:18px;font-weight:800;color:var(--green)">S/ ${parseFloat(b.monto).toFixed(2)}</div>
          <button class="btn btn-teal btn-xs" style="margin-top:5px" onclick="event.stopPropagation();imprimirBoleta('${b.id}')"><i class="fas fa-print"></i> PDF</button>
        </div>
      </div>
    </div>`).join('');
}

/* ═══════════════════════════════
   PACIENTES
═══════════════════════════════ */
function pacColor(id) {
  return COLORS[parseInt((id || '0').replace(/\D/g, '').slice(-3) || '0') % COLORS.length];
}

function abrirModalPac() {
  document.getElementById('mpac-id').value = '';
  document.getElementById('mpac-title').textContent = 'Nuevo paciente';
  ['mpac-nom','mpac-ape','mpac-dni','mpac-edad','mpac-tel','mpac-dir','mpac-email','mpac-emer','mpac-ant'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('mpac-sex').value = '';
  openModal('modal-paciente');
}

function guardarPaciente() {
  const nom = document.getElementById('mpac-nom').value.trim();
  const ape = document.getElementById('mpac-ape').value.trim();
  if (!nom || !ape) { toast('Nombre y apellido requeridos', 'error'); return; }
  const id = document.getElementById('mpac-id').value;
  const data = {
    id: id || Date.now() + '_' + Math.random().toString(36).slice(2, 7),
    nombres: nom, apellidos: ape,
    dni: document.getElementById('mpac-dni').value,
    edad: document.getElementById('mpac-edad').value,
    sexo: document.getElementById('mpac-sex').value,
    telefono: document.getElementById('mpac-tel').value,
    direccion: document.getElementById('mpac-dir').value,
    email: document.getElementById('mpac-email').value,
    emergencia: document.getElementById('mpac-emer').value,
    antecedentes: document.getElementById('mpac-ant').value,
  };
  if (id) {
    const i = S.pacientes.findIndex(p => p.id === id);
    if (i >= 0) { data.creado = S.pacientes[i].creado; S.pacientes[i] = data; }
    addAct(`Paciente <strong>${nom} ${ape}</strong> actualizado`, 'amber');
  } else {
    data.creado = new Date().toISOString();
    S.pacientes.unshift(data);
    addAct(`Nuevo paciente <strong>${nom} ${ape}</strong>`, 'green');
  }
  save(); closeModal('modal-paciente'); renderPacientes(); updateDashboard();
  toast(id ? 'Paciente actualizado' : 'Paciente registrado');
}

function renderPacientes() {
  const q = (document.getElementById('pac-search')?.value || '').toLowerCase();
  const sex = document.getElementById('filter-sex')?.value || '';
  const perPage = parseInt(document.getElementById('pac-per-page')?.value || '25');
  let list = S.pacientes.filter(p => {
    const matchQ = !q || (p.nombres + ' ' + p.apellidos + (p.dni || '') + (p.antecedentes || '')).toLowerCase().includes(q)
      || S.historial.some(h => h.pacienteId === p.id && (h.diagnostico || '').toLowerCase().includes(q));
    return matchQ && (!sex || p.sexo === sex);
  });
  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  if (pacPage >= totalPages) pacPage = 0;
  const paged = list.slice(pacPage * perPage, (pacPage + 1) * perPage);

  const infoEl = document.getElementById('pac-pag-info');
  const pagEl  = document.getElementById('pac-pagination');
  const el     = document.getElementById('pac-list');
  const cntLbl = document.getElementById('pac-count-lbl');
  if (cntLbl) cntLbl.textContent = `${total.toLocaleString('es-PE')} paciente${total !== 1 ? 's' : ''} registrado${total !== 1 ? 's' : ''}`;
  if (infoEl) infoEl.innerHTML = `<span>Mostrando ${paged.length ? pacPage * perPage + 1 : 0}–${Math.min((pacPage + 1) * perPage, total)} de ${total.toLocaleString('es-PE')} pacientes</span>`;

  if (!paged.length) {
    el.innerHTML = `<div class="empty"><i class="fas fa-users"></i><h3>${S.pacientes.length ? 'Sin resultados' : 'Sin pacientes'}</h3><p>${S.pacientes.length ? 'Intenta con otro término' : 'Registra el primer paciente'}</p></div>`;
    if (pagEl) pagEl.innerHTML = '';
    return;
  }

  el.innerHTML = paged.map(p => {
    const ult = S.historial.filter(h => h.pacienteId === p.id).sort((a, b) => b.fecha > a.fecha ? 1 : -1)[0];
    const bolCount = S.boletas.filter(b => b.pacienteId === p.id).length;
    return `<div class="pac-item" onclick="verPaciente('${p.id}')">
      <div class="pac-av" style="background:${pacColor(p.id)}">${initials(p.nombres + ' ' + p.apellidos)}</div>
      <div class="pac-info">
        <h4>${p.nombres} ${p.apellidos}</h4>
        <p>DNI: ${p.dni || '—'} · ${p.sexo === 'M' ? '♂ Masc.' : p.sexo === 'F' ? '♀ Fem.' : '—'} · ${p.edad ? p.edad + ' años' : '—'}${ult ? ' · Última: ' + ult.fecha : ' · Sin consultas'}${bolCount ? ` · <span style="color:var(--teal)">${bolCount} boleta${bolCount > 1 ? 's' : ''}</span>` : ''}</p>
      </div>
      <div class="pac-actions" onclick="event.stopPropagation()">
        <button class="btn btn-outline btn-icon btn-sm" title="Editar" onclick="editarPaciente('${p.id}')"><i class="fas fa-edit"></i></button>
        <button class="btn btn-icon btn-sm" style="background:var(--red-l);color:var(--red)" title="Eliminar" onclick="eliminarPaciente('${p.id}')"><i class="fas fa-trash"></i></button>
      </div>
    </div>`;
  }).join('');

  // Paginación
  if (pagEl) {
    let html = '';
    if (totalPages > 1) {
      html += `<button class="pag-btn" onclick="pacPage=Math.max(0,pacPage-1);renderPacientes()" ${pacPage === 0 ? 'disabled' : ''}>‹</button>`;
      const start = Math.max(0, pacPage - 2);
      const end   = Math.min(totalPages - 1, pacPage + 2);
      if (start > 0) html += `<button class="pag-btn" onclick="pacPage=0;renderPacientes()">1</button>${start > 1 ? '<span style="padding:5px 4px;font-size:12px;color:var(--slate-400)">…</span>' : ''}`;
      for (let i = start; i <= end; i++) html += `<button class="pag-btn ${i === pacPage ? 'active' : ''}" onclick="pacPage=${i};renderPacientes()">${i + 1}</button>`;
      if (end < totalPages - 1) html += `${end < totalPages - 2 ? '<span style="padding:5px 4px;font-size:12px;color:var(--slate-400)">…</span>' : ''}<button class="pag-btn" onclick="pacPage=${totalPages-1};renderPacientes()">${totalPages}</button>`;
      html += `<button class="pag-btn" onclick="pacPage=Math.min(${totalPages-1},pacPage+1);renderPacientes()" ${pacPage === totalPages - 1 ? 'disabled' : ''}>›</button>`;
    }
    pagEl.innerHTML = html;
  }
}

function verPaciente(id) {
  currentPacId = id;
  const p = S.pacientes.find(x => x.id === id); if (!p) return;
  document.getElementById('det-titulo').textContent = p.nombres + ' ' + p.apellidos;
  document.getElementById('det-nombre').textContent = p.nombres + ' ' + p.apellidos;
  document.getElementById('det-sub').textContent =
    (p.dni ? 'DNI: ' + p.dni : '') +
    (p.sexo ? ' · ' + (p.sexo === 'M' ? 'Masculino' : p.sexo === 'F' ? 'Femenino' : '—') : '') +
    (p.edad ? ' · ' + p.edad + ' años' : '');
  document.getElementById('det-avatar').textContent = initials(p.nombres + ' ' + p.apellidos);
  document.getElementById('det-info').innerHTML = `
    <div class="info-item"><label>DNI</label><p>${p.dni || '—'}</p></div>
    <div class="info-item"><label>Edad</label><p>${p.edad ? p.edad + ' años' : '—'}</p></div>
    <div class="info-item"><label>Sexo</label><p>${p.sexo === 'M' ? 'Masculino' : p.sexo === 'F' ? 'Femenino' : '—'}</p></div>
    <div class="info-item"><label>Teléfono</label><p>${p.telefono || '—'}</p></div>
    <div class="info-item"><label>Correo</label><p>${p.email || '—'}</p></div>
    <div class="info-item"><label>Dirección</label><p>${p.direccion || '—'}</p></div>
    <div class="info-item"><label>Emergencia</label><p>${p.emergencia || '—'}</p></div>
    ${p.antecedentes ? `<div class="info-item" style="grid-column:1/-1"><label>Antecedentes</label><p style="white-space:pre-wrap">${p.antecedentes}</p></div>` : ''}`;
  renderHistDet(); renderRecDet(); renderBoletasPac(); renderCitDet();
  gotoPage('detalle');
  document.querySelectorAll('#page-detalle .tab').forEach((t, i) => t.classList.toggle('active', i === 0));
  document.querySelectorAll('#page-detalle .tab-panel').forEach((t, i) => t.classList.toggle('active', i === 0));
}

function editarPaciente(id) {
  const p = S.pacientes.find(x => x.id === id); if (!p) return;
  document.getElementById('mpac-id').value = p.id;
  document.getElementById('mpac-nom').value = p.nombres;
  document.getElementById('mpac-ape').value = p.apellidos;
  document.getElementById('mpac-dni').value = p.dni || '';
  document.getElementById('mpac-edad').value = p.edad || '';
  document.getElementById('mpac-sex').value = p.sexo || '';
  document.getElementById('mpac-tel').value = p.telefono || '';
  document.getElementById('mpac-dir').value = p.direccion || '';
  document.getElementById('mpac-email').value = p.email || '';
  document.getElementById('mpac-emer').value = p.emergencia || '';
  document.getElementById('mpac-ant').value = p.antecedentes || '';
  document.getElementById('mpac-title').textContent = 'Editar paciente';
  openModal('modal-paciente');
}

function editarPacienteActual() { if (currentPacId) editarPaciente(currentPacId); }

function eliminarPaciente(id) {
  if (!confirm('¿Mover este paciente a la papelera?')) return;
  const p = S.pacientes.find(x => x.id === id); if (!p) return;
  S.papelera.push({ ...p, eliminado: new Date().toISOString() });
  S.pacientes = S.pacientes.filter(x => x.id !== id);
  addAct(`Paciente <strong>${p.nombres} ${p.apellidos}</strong> eliminado`, 'red');
  save(); renderPacientes(); updateDashboard(); updateTrashBadge();
  toast('Movido a papelera', 'warn');
}

/* ═══════════════════════════════
   HISTORIAL DETALLE
═══════════════════════════════ */
function renderHistDet() {
  if (!currentPacId) return;
  const items = S.historial
    .filter(h => h.pacienteId === currentPacId)
    .sort((a, b) => (b.fechaHora || b.fecha) > (a.fechaHora || a.fecha) ? 1 : -1);
  document.getElementById('hist-count').textContent = items.length + ' consulta' + (items.length !== 1 ? 's' : '');
  const el = document.getElementById('historial-items');
  if (!items.length) { el.innerHTML = '<div class="empty"><i class="fas fa-file-medical"></i><h3>Sin consultas registradas</h3></div>'; return; }

  const grupos = {};
  items.forEach(h => {
    const d = new Date(h.fecha + 'T00:00:00');
    const key = d.getFullYear() + '-' + String(d.getMonth()).padStart(2, '0');
    const lbl = MESES[d.getMonth()] + ' ' + d.getFullYear();
    if (!grupos[key]) grupos[key] = { lbl, items: [] };
    grupos[key].items.push(h);
  });

  let html = '';
  Object.keys(grupos).sort((a, b) => b.localeCompare(a)).forEach(key => {
    const g = grupos[key];
    html += `<div style="margin-bottom:6px;margin-top:18px;display:flex;align-items:center;gap:10px">
      <div style="background:linear-gradient(135deg,var(--brand),var(--brand2));color:#fff;font-size:11px;font-weight:800;padding:4px 14px;border-radius:20px;letter-spacing:.04em">${g.lbl}</div>
      <div style="flex:1;height:1px;background:var(--slate-200)"></div>
      <div style="font-size:10px;color:var(--slate-400);font-weight:600">${g.items.length} consulta${g.items.length !== 1 ? 's' : ''}</div>
    </div>`;
    g.items.forEach(h => { html += buildHistItem(h); });
  });
  el.innerHTML = html;
}

function buildHistItem(h) {
  const sv = SEVI[h.gravedad] || SEVI.leve;
  const [cls, ...rest] = sv.split(' ');
  const v = h.vitales || {};
  const vItems = [
    v.pa && { lbl: 'P.A.', val: v.pa, u: 'mmHg' },
    v.fc && { lbl: 'F.C.', val: v.fc, u: 'lpm' },
    v.sat && { lbl: 'SatO₂', val: v.sat, u: '%' },
    v.temp && { lbl: 'Temp.', val: v.temp, u: '°C' },
    v.peso && { lbl: 'Peso', val: v.peso, u: 'kg' },
    v.imc && { lbl: 'IMC', val: v.imc, u: 'kg/m²' }
  ].filter(Boolean);
  const bol = S.boletas.find(b => b.histId === h.id);
  const cobro = S.cobros.find(c => c.histId === h.id);
  const monto = bol ? bol.monto : (cobro ? cobro.monto : null);
  const d = new Date(h.fecha + 'T00:00:00');
  const isVirtual = h.tipo === 'virtual';

  return `<div class="hist-item">
    <div class="hist-hd" onclick="toggleHist(this)">
      <div style="display:flex;align-items:center;gap:10px;flex:1;min-width:0;flex-wrap:wrap">
        <div style="background:var(--brand-light);border:1.5px solid var(--brand-mid);border-radius:8px;padding:5px 10px;text-align:center;min-width:52px;flex-shrink:0">
          <div style="font-size:17px;font-weight:800;color:var(--brand2);line-height:1">${d.getDate()}</div>
          <div style="font-size:9px;font-weight:700;color:var(--brand);text-transform:uppercase">${d.toLocaleDateString('es-PE',{weekday:'short'})}</div>
        </div>
        <div style="flex:1;min-width:0">
          <div style="font-size:13px;font-weight:700;color:var(--slate-900)">${h.diagnostico}</div>
          <div style="font-size:11px;color:var(--slate-500);margin-top:2px">${h.hora || ''} ${h.motivo ? '· ' + h.motivo : ''}</div>
        </div>
        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
          ${isVirtual ? '<span class="badge b-virtual">📹 Virtual</span>' : ''}
          ${bol ? `<span class="badge b-teal">📄 ${bol.id}</span>` : ''}
          ${monto ? `<span style="font-size:10px;background:var(--green-l);color:var(--green);padding:2px 8px;border-radius:10px;font-weight:700">S/ ${parseFloat(monto).toFixed(2)}</span>` : ''}
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;margin-left:8px">
        <span class="badge ${cls}">${rest.join(' ')}</span>
        ${bol ? `<button class="btn btn-icon btn-xs" style="background:var(--teal-l);color:var(--teal)" onclick="mostrarBoletaModal('${bol.id}');event.stopPropagation()" title="Ver boleta"><i class="fas fa-receipt"></i></button>` : ''}
        <button class="btn btn-icon btn-xs" style="background:var(--brand-light);color:var(--brand2)" onclick="generarPDFHist('${h.id}',event)" title="PDF"><i class="fas fa-file-pdf"></i></button>
        <button class="btn btn-icon btn-xs" style="background:var(--red-l);color:var(--red)" onclick="eliminarHist('${h.id}',event)" title="Eliminar"><i class="fas fa-trash"></i></button>
        <i class="fas fa-chevron-down" style="color:var(--slate-400);font-size:11px;transition:.2s"></i>
      </div>
    </div>
    <div class="hist-body">
      ${isVirtual && h.meetLink ? `<div style="margin-bottom:12px;padding:8px 12px;background:var(--purple-l);border-radius:9px;border-left:3px solid var(--purple)"><span style="font-size:11px;font-weight:700;color:var(--purple)">📹 Enlace de videollamada: </span><a href="${h.meetLink}" target="_blank" style="color:var(--purple);font-size:11px;font-weight:600">${h.meetLink}</a></div>` : ''}
      ${vItems.length ? `<div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px">
        ${vItems.map(vi => `<div style="background:var(--brand-light);border:1px solid var(--brand-mid);border-radius:8px;padding:8px 12px;text-align:center;min-width:72px">
          <div style="font-size:9px;font-weight:700;color:var(--brand);text-transform:uppercase;letter-spacing:.04em;margin-bottom:3px">${vi.lbl}</div>
          <div style="font-size:15px;font-weight:800;color:var(--brand2);line-height:1">${vi.val}</div>
          <div style="font-size:9px;color:var(--slate-400);margin-top:2px">${vi.u}</div>
        </div>`).join('')}
      </div>` : ''}
      <div class="h-grid">
        ${h.motivo    ? `<div class="hf"><label>Motivo</label><p>${h.motivo}</p></div>` : ''}
        ${h.sintomas  ? `<div class="hf"><label>Síntomas</label><p>${h.sintomas}</p></div>` : ''}
        ${h.relatoCronologico ? `<div class="hf full"><label>Relato cronológico</label><p style="white-space:pre-wrap">${h.relatoCronologico}</p></div>` : ''}
        ${h.diagnostico ? `<div class="hf"><label>Diagnóstico</label><p style="font-weight:700;color:var(--brand)">${h.diagnostico}</p></div>` : ''}
        ${h.tratamiento ? `<div class="hf"><label>Tratamiento</label><p>${h.tratamiento}</p></div>` : ''}
        ${h.observaciones ? `<div class="hf full"><label>Observaciones</label><p style="white-space:pre-wrap">${h.observaciones}</p></div>` : ''}
        ${h.evolucion ? `<div class="hf"><label>Evolución</label><p>${h.evolucion}</p></div>` : ''}
        ${h.proximaCita ? `<div class="hf"><label>Próxima cita</label><p>${h.proximaCita}</p></div>` : ''}
      </div>
    </div>
  </div>`;
}

function toggleHist(el) {
  const body = el.nextElementSibling;
  body.classList.toggle('open');
  const icon = el.querySelector('.fa-chevron-down');
  if (icon) icon.style.transform = body.classList.contains('open') ? 'rotate(180deg)' : '';
}

function eliminarHist(id, e) {
  e.stopPropagation();
  if (!confirm('¿Eliminar esta consulta?')) return;
  S.historial = S.historial.filter(h => h.id !== id);
  save(); renderHistDet(); renderHistorialGlobal(); updateDashboard();
  toast('Consulta eliminada', 'warn');
}

function generarPDFHist(histId, e) {
  e.stopPropagation();
  const h = S.historial.find(x => x.id === histId); if (!h) return;
  const p = S.pacientes.find(x => x.id === h.pacienteId);
  const recs = S.recetas.filter(r => r.pacienteId === h.pacienteId && r.fecha === h.fecha);
  const bol = S.boletas.find(b => b.histId === h.id);
  generarPDFCompletoPaciente(h, p, recs, null, bol);
}

/* ═══════════════════════════════
   HISTORIAL GLOBAL
═══════════════════════════════ */
function renderHistorialGlobal() {
  const selPac = document.getElementById('hist-filter-pac');
  const selMes = document.getElementById('hist-filter-mes');
  if (!selPac || !selMes) return;
  const prevPac = selPac.value, prevMes = selMes.value;
  selPac.innerHTML = '<option value="">Todos los pacientes</option>' +
    S.pacientes.map(p => `<option value="${p.id}">${p.nombres} ${p.apellidos}</option>`).join('');
  selPac.value = prevPac;
  const mesesSet = new Set();
  S.historial.forEach(h => { const d = new Date(h.fecha + 'T00:00:00'); mesesSet.add(d.getFullYear() + '-' + String(d.getMonth()).padStart(2, '0')); });
  selMes.innerHTML = '<option value="">Todos los meses</option>' +
    [...mesesSet].sort((a, b) => b.localeCompare(a)).map(m => {
      const [y, mo] = m.split('-');
      return `<option value="${m}">${MESES[parseInt(mo)]} ${y}</option>`;
    }).join('');
  selMes.value = prevMes;

  let items = S.historial.sort((a, b) => (b.fechaHora || b.fecha) > (a.fechaHora || a.fecha) ? 1 : -1);
  if (prevPac) items = items.filter(h => h.pacienteId === prevPac);
  if (prevMes) {
    const [fy, fm] = prevMes.split('-');
    items = items.filter(h => {
      const d = new Date(h.fecha + 'T00:00:00');
      return d.getFullYear() === parseInt(fy) && d.getMonth() === parseInt(fm);
    });
  }

  const cont = document.getElementById('historial-global-content');
  if (!items.length) {
    cont.innerHTML = '<div class="card"><div class="card-body"><div class="empty"><i class="fas fa-file-medical"></i><h3>Sin consultas en este período</h3></div></div></div>';
    return;
  }
  const grupos = {};
  items.forEach(h => {
    const d = new Date(h.fecha + 'T00:00:00');
    const key = d.getFullYear() + '-' + String(d.getMonth()).padStart(2, '0');
    const lbl = MESES[d.getMonth()] + ' ' + d.getFullYear();
    if (!grupos[key]) grupos[key] = { lbl, items: [] };
    grupos[key].items.push(h);
  });

  let html = `<div style="font-size:12px;color:var(--slate-500);margin-bottom:12px;font-weight:600">${items.length} consulta${items.length !== 1 ? 's' : ''} encontrada${items.length !== 1 ? 's' : ''}</div>`;
  Object.keys(grupos).sort((a, b) => b.localeCompare(a)).forEach(key => {
    const g = grupos[key];
    html += `<div style="margin-bottom:6px;margin-top:16px;display:flex;align-items:center;gap:10px">
      <div style="background:linear-gradient(135deg,var(--brand),var(--brand2));color:#fff;font-size:11px;font-weight:800;padding:4px 16px;border-radius:20px;letter-spacing:.04em">${g.lbl}</div>
      <div style="flex:1;height:1px;background:var(--slate-200)"></div>
      <div style="font-size:10px;color:var(--slate-400);font-weight:600">${g.items.length} consulta${g.items.length !== 1 ? 's' : ''}</div>
    </div>`;
    g.items.forEach(h => {
      const p = S.pacientes.find(x => x.id === h.pacienteId);
      const bol = S.boletas.find(b => b.histId === h.id);
      const cobro = S.cobros.find(c => c.histId === h.id);
      const monto = bol ? bol.monto : (cobro ? cobro.monto : null);
      const sv = SEVI[h.gravedad] || SEVI.leve;
      const [cls, ...rest] = sv.split(' ');
      const d = new Date(h.fecha + 'T00:00:00');
      html += `<div class="hist-item card" style="margin-bottom:8px;border-radius:11px;overflow:hidden">
        <div class="hist-hd" onclick="toggleHist(this)" style="padding:13px 16px">
          <div style="display:flex;align-items:center;gap:10px;flex:1;min-width:0;flex-wrap:wrap">
            <div style="background:var(--brand-light);border:1.5px solid var(--brand-mid);border-radius:8px;padding:5px 10px;text-align:center;min-width:48px;flex-shrink:0">
              <div style="font-size:16px;font-weight:800;color:var(--brand2);line-height:1">${d.getDate()}</div>
              <div style="font-size:9px;font-weight:700;color:var(--brand);text-transform:uppercase">${d.toLocaleDateString('es-PE',{weekday:'short'})}</div>
            </div>
            <div style="flex:1;min-width:0">
              <div style="font-size:13px;font-weight:700;color:var(--slate-900)">${h.diagnostico}</div>
              <div style="font-size:11px;color:var(--slate-500);margin-top:2px">${p ? `<strong>${p.nombres} ${p.apellidos}</strong> ·` : ''} ${h.hora || ''} ${h.motivo ? '· ' + h.motivo : ''}</div>
            </div>
            <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
              ${h.tipo === 'virtual' ? '<span class="badge b-virtual">📹 Virtual</span>' : ''}
              ${bol ? `<span class="badge b-teal">📄 ${bol.id}</span>` : ''}
              ${monto ? `<span style="font-size:10px;background:var(--green-l);color:var(--green);padding:2px 8px;border-radius:10px;font-weight:700">S/ ${parseFloat(monto).toFixed(2)}</span>` : ''}
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;margin-left:8px">
            <span class="badge ${cls}">${rest.join(' ')}</span>
            ${p ? `<button class="btn btn-outline btn-xs" onclick="verPaciente('${p.id}');event.stopPropagation()"><i class="fas fa-user"></i></button>` : ''}
            <button class="btn btn-icon btn-xs" style="background:var(--brand-light);color:var(--brand2)" onclick="generarPDFHist('${h.id}',event)"><i class="fas fa-file-pdf"></i></button>
            <i class="fas fa-chevron-down" style="color:var(--slate-400);font-size:11px;transition:.2s"></i>
          </div>
        </div>
        <div class="hist-body" style="padding:15px 16px">
          <div class="h-grid">
            ${h.motivo    ? `<div class="hf"><label>Motivo</label><p>${h.motivo}</p></div>` : ''}
            ${h.sintomas  ? `<div class="hf"><label>Síntomas</label><p>${h.sintomas}</p></div>` : ''}
            ${h.tratamiento ? `<div class="hf"><label>Tratamiento</label><p>${h.tratamiento}</p></div>` : ''}
            ${h.observaciones ? `<div class="hf full"><label>Observaciones</label><p style="white-space:pre-wrap">${h.observaciones}</p></div>` : ''}
          </div>
        </div>
      </div>`;
    });
  });
  cont.innerHTML = html;
}

/* ═══════════════════════════════
   RECETAS
═══════════════════════════════ */
function renderRecDet() {
  if (!currentPacId) return;
  const items = S.recetas.filter(r => r.pacienteId === currentPacId).sort((a, b) => b.fecha > a.fecha ? 1 : -1);
  const el = document.getElementById('recetas-items');
  if (!items.length) { el.innerHTML = '<div class="empty"><i class="fas fa-prescription-bottle-alt"></i><h3>Sin recetas</h3></div>'; return; }
  el.innerHTML = items.map(r => `
    <div class="rec-item">
      <div style="font-size:22px">💊</div>
      <div class="rec-info" style="flex:1">
        <h4>${r.medicamento}</h4>
        <p>${[r.dosis, r.via, r.frecuencia, r.duracion].filter(Boolean).join(' · ')}${r.indicaciones ? ' — ' + r.indicaciones : ''}</p>
        <p style="color:var(--slate-400);font-size:10px;margin-top:2px">${r.fecha}${r.hora ? ' ' + r.hora : ''}</p>
      </div>
      <button class="btn btn-icon btn-xs" style="background:var(--red-l);color:var(--red)" onclick="eliminarRec('${r.id}')"><i class="fas fa-trash"></i></button>
    </div>`).join('');
}

function eliminarRec(id) {
  if (!confirm('¿Eliminar receta?')) return;
  S.recetas = S.recetas.filter(r => r.id !== id);
  save(); renderRecDet(); toast('Receta eliminada', 'warn');
}

function filtrarRecetas(per, btn) {
  recPeriodo = per;
  if (btn) { document.querySelectorAll('#page-recetas .range-btn').forEach(b => b.classList.remove('active')); btn.classList.add('active'); }
  const recs = filtrarPorPeriodo(S.recetas, per);
  const el = document.getElementById('recetas-list');
  if (!recs.length) { el.innerHTML = '<div class="empty"><i class="fas fa-prescription-bottle-alt"></i><h3>Sin recetas en este período</h3></div>'; return; }
  el.innerHTML = recs.map(r => {
    const p = S.pacientes.find(x => x.id === r.pacienteId);
    return `<div class="rec-item">
      <div style="font-size:22px">💊</div>
      <div class="rec-info" style="flex:1">
        <h4>${r.medicamento}</h4>
        <p>${[r.dosis, r.via, r.frecuencia, r.duracion].filter(Boolean).join(' · ')}${r.indicaciones ? ' — ' + r.indicaciones : ''}</p>
        <p style="color:var(--slate-400);font-size:10px;margin-top:2px">${r.fecha}${r.hora ? ' ' + r.hora : ''} · ${p ? p.nombres + ' ' + p.apellidos : '—'}</p>
      </div>
    </div>`;
  }).join('');
}

/* ═══════════════════════════════
   FINANZAS
═══════════════════════════════ */
function filtrarPorPeriodo(arr, per) {
  const now = new Date();
  const today = now.toISOString().split('T')[0];
  return arr.filter(x => {
    const d = new Date(x.fecha);
    if (per === 'dia')    return x.fecha === today;
    if (per === 'semana') { const ini = new Date(now); ini.setDate(now.getDate() - now.getDay()); return d >= ini; }
    if (per === 'mes')    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    if (per === 'anual')  return d.getFullYear() === now.getFullYear();
    return true;
  });
}

function updateFinStats() {
  const sum = arr => arr.reduce((a, c) => a + (parseFloat(c.monto) || 0), 0);
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  set('fin-dia', 'S/ ' + sum(filtrarPorPeriodo(S.cobros, 'dia')).toFixed(2));
  set('fin-sem', 'S/ ' + sum(filtrarPorPeriodo(S.cobros, 'semana')).toFixed(2));
  set('fin-mes', 'S/ ' + sum(filtrarPorPeriodo(S.cobros, 'mes')).toFixed(2));
  set('fin-anio', 'S/ ' + sum(filtrarPorPeriodo(S.cobros, 'anual')).toFixed(2));
}

function filtrarFinanzas(per, btn) {
  finPeriodo = per;
  if (btn) { document.querySelectorAll('#page-finanzas .range-btn').forEach(b => b.classList.remove('active')); btn.classList.add('active'); }
  updateFinStats();
  const cobros = filtrarPorPeriodo(S.cobros, per).sort((a, b) => b.fecha > a.fecha ? 1 : -1);
  const tbody = document.getElementById('fin-tabla');
  if (!cobros.length) { tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--slate-400);padding:32px">Sin cobros en este período</td></tr>'; return; }
  tbody.innerHTML = cobros.map(c => {
    const p = S.pacientes.find(x => x.id === c.pacienteId);
    const bol = S.boletas.find(b => b.cobroId === c.id);
    return `<tr>
      <td>${c.fecha}${c.hora ? ` <span style="color:var(--slate-400);font-size:11px">${c.hora}</span>` : ''}</td>
      <td>${p ? p.nombres + ' ' + p.apellidos : '—'}</td>
      <td><span class="badge b-blue">${c.tipoPago || 'Efectivo'}</span></td>
      <td>${bol ? `<span class="badge b-teal" style="cursor:pointer" onclick="mostrarBoletaModal('${bol.id}')">${bol.id}</span>` : '<span style="font-size:11px;color:var(--slate-400)">—</span>'}</td>
      <td style="font-weight:800;color:var(--green)">S/ ${parseFloat(c.monto).toFixed(2)}</td>
      <td><button class="btn btn-icon btn-xs" style="background:var(--red-l);color:var(--red)" onclick="eliminarCobro('${c.id}')"><i class="fas fa-trash"></i></button></td>
    </tr>`;
  }).join('');
}

function eliminarCobro(id) {
  if (!confirm('¿Eliminar este cobro?')) return;
  S.cobros = S.cobros.filter(c => c.id !== id);
  save(); filtrarFinanzas(finPeriodo, null); toast('Cobro eliminado', 'warn');
}

function limpiarFinanzas() {
  if (!confirm('¿Eliminar TODOS los registros de caja?')) return;
  S.cobros = []; save(); filtrarFinanzas(finPeriodo, null); toast('Caja limpiada', 'warn');
}

/* ═══════════════════════════════
   REPORTES
═══════════════════════════════ */
function updateReportes() {
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  set('rp-pac', S.pacientes.length.toLocaleString('es-PE'));
  set('rp-hist', S.historial.length);
  set('rp-rec', S.recetas.length);
  set('rp-ing', 'S/ ' + S.cobros.reduce((a, c) => a + (parseFloat(c.monto) || 0), 0).toFixed(2));

  const freq = {};
  S.historial.forEach(h => { if (h.diagnostico) freq[h.diagnostico] = (freq[h.diagnostico] || 0) + 1; });
  const sorted = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const el = document.getElementById('rp-diags');
  if (!sorted.length) { el.innerHTML = '<p style="font-size:12px;color:var(--slate-400)">Sin datos</p>'; }
  else {
    const max = sorted[0][1];
    el.innerHTML = '<div class="bar-chart">' + sorted.map(([k, v]) =>
      `<div class="bar-row"><div class="bar-lbl" title="${k}">${k.slice(0, 17)}</div><div class="bar-track"><div class="bar-fill" style="width:${Math.round(v/max*100)}%"></div></div><div class="bar-val">${v}</div></div>`
    ).join('') + '</div>';
  }

  const total = S.pacientes.length;
  const m = S.pacientes.filter(p => p.sexo === 'M').length;
  const f = S.pacientes.filter(p => p.sexo === 'F').length;
  const sexEl = document.getElementById('rp-sexo');
  if (sexEl) sexEl.innerHTML = `<div style="display:flex;gap:12px;margin-top:4px">
    <div style="flex:1;text-align:center;background:var(--brand-light);border-radius:11px;padding:18px"><div style="font-size:28px;font-weight:800;color:var(--brand2)">${m}</div><div style="font-size:11px;color:var(--slate-500);margin-top:3px;font-weight:600">Masculino</div><div style="font-size:10px;color:var(--slate-400);margin-top:2px">${total ? Math.round(m/total*100) : 0}%</div></div>
    <div style="flex:1;text-align:center;background:#fce7f3;border-radius:11px;padding:18px"><div style="font-size:28px;font-weight:800;color:#db2777">${f}</div><div style="font-size:11px;color:var(--slate-500);margin-top:3px;font-weight:600">Femenino</div><div style="font-size:10px;color:var(--slate-400);margin-top:2px">${total ? Math.round(f/total*100) : 0}%</div></div>
  </div>`;

  const tbody = document.getElementById('rp-ultimas');
  if (tbody) {
    const rows = S.pacientes
      .map(p => { const ult = S.historial.filter(h => h.pacienteId === p.id).sort((a, b) => b.fecha > a.fecha ? 1 : -1)[0]; return { p, ult }; })
      .sort((a, b) => { if (!a.ult && !b.ult) return 0; if (!a.ult) return 1; if (!b.ult) return -1; return b.ult.fecha > a.ult.fecha ? 1 : -1; });
    tbody.innerHTML = rows.map(({ p, ult }) =>
      `<tr><td><strong>${p.nombres} ${p.apellidos}</strong></td><td>${p.dni || '—'}</td><td>${ult ? ult.fecha + (ult.hora ? ' ' + ult.hora : '') : 'Sin consultas'}</td><td>${ult ? ult.diagnostico : '—'}</td><td><button class="btn btn-outline btn-xs" onclick="verPaciente('${p.id}')"><i class="fas fa-eye"></i></button></td></tr>`
    ).join('');
  }
}

/* ═══════════════════════════════
   PAPELERA
═══════════════════════════════ */
function updateTrashBadge() {
  const el = document.getElementById('trash-count');
  if (el) el.textContent = S.papelera.length;
}

function renderPapelera() {
  const el = document.getElementById('trash-list');
  if (!S.papelera.length) { el.innerHTML = '<div class="empty"><i class="fas fa-trash-alt"></i><h3>Papelera vacía</h3></div>'; return; }
  el.innerHTML = S.papelera.map(p => `
    <div class="trash-item">
      <div class="pac-av" style="background:${pacColor(p.id)};width:38px;height:38px;font-size:12px">${initials(p.nombres + ' ' + p.apellidos)}</div>
      <div style="flex:1">
        <div style="font-size:13px;font-weight:700">${p.nombres} ${p.apellidos}</div>
        <div style="font-size:11px;color:var(--slate-500)">DNI: ${p.dni || '—'} · Eliminado: ${new Date(p.eliminado).toLocaleDateString('es-PE')}</div>
      </div>
      <button class="btn btn-success btn-xs" onclick="recuperarPac('${p.id}')"><i class="fas fa-undo"></i> Recuperar</button>
      <button class="btn btn-danger btn-xs" onclick="borrarDef('${p.id}')"><i class="fas fa-times"></i></button>
    </div>`).join('');
}

function recuperarPac(id) {
  const p = S.papelera.find(x => x.id === id); if (!p) return;
  delete p.eliminado;
  S.pacientes.unshift(p);
  S.papelera = S.papelera.filter(x => x.id !== id);
  addAct(`Paciente <strong>${p.nombres} ${p.apellidos}</strong> recuperado`, 'green');
  save(); renderPapelera(); renderPacientes(); updateDashboard(); updateTrashBadge();
  toast('Paciente recuperado');
}

function borrarDef(id) {
  if (!confirm('¿Eliminar permanentemente?')) return;
  S.papelera = S.papelera.filter(x => x.id !== id);
  save(); renderPapelera(); updateTrashBadge(); toast('Eliminado', 'warn');
}

function vaciarPapelera() {
  if (!S.papelera.length) { toast('Ya está vacía', 'warn'); return; }
  if (!confirm(`¿Eliminar permanentemente ${S.papelera.length} paciente(s)?`)) return;
  S.papelera = []; save(); renderPapelera(); updateTrashBadge(); toast('Papelera vaciada');
}

/* ═══════════════════════════════
   CONFIGURACIÓN
═══════════════════════════════ */
function guardarConfig() {
  S.doctor = {
    nombre:      document.getElementById('cfg-nombre').value.trim() || DOCTOR_DEFAULT.nombre,
    cmp:         document.getElementById('cfg-cmp').value.trim()    || DOCTOR_DEFAULT.cmp,
    ruc:         document.getElementById('cfg-ruc').value.trim()    || DOCTOR_DEFAULT.ruc,
    especialidad: document.getElementById('cfg-spec').value.trim()  || DOCTOR_DEFAULT.especialidad,
    tel:         document.getElementById('cfg-tel').value,
    email:       document.getElementById('cfg-email').value,
    dir:         document.getElementById('cfg-dir').value,
    firma:       document.getElementById('cfg-firma').value
  };
  save(); updateDoctorUI(); toast('Configuración guardada');
}

function reinicioCompleto() {
  if (!confirm('⚠️ REINICIO TOTAL: Se eliminarán TODOS los datos. ¿Continuar?')) return;
  if (!confirm('Última confirmación. Esta acción es irreversible. ¿Seguro?')) return;
  S = { loggedIn: true, doctor: { ...S.doctor }, pacientes: [], papelera: [], historial: [], recetas: [], citas: [], cobros: [], boletas: [], actividad: [], boletaSeq: 1, cloudKey: S.cloudKey || '', cloudBin: S.cloudBin || '' };
  save(); refreshAllViews(); toast('Sistema reiniciado', 'warn');
}

function exportarDatos() {
  const b = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(b);
  a.download = 'backup_mendoza_' + new Date().toISOString().split('T')[0] + '.json';
  a.click();
  toast('Backup exportado');
}

function importarBackupJSON(input) {
  const f = input.files[0]; if (!f) return;
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const data = JSON.parse(e.target.result);
      if (!data.pacientes) throw new Error('Formato inválido');
      if (!confirm(`¿Importar backup?\nPacientes: ${data.pacientes.length}\nHistorial: ${data.historial?.length || 0}`)) return;
      const key = S.cloudKey, bin = S.cloudBin;
      S = { ...data, cloudKey: key, cloudBin: bin };
      save(); refreshAllViews(); toast('Backup importado correctamente');
    } catch (er) { toast('Error al importar: ' + er.message, 'error'); }
  };
  reader.readAsText(f);
  input.value = '';
}

/* ═══════════════════════════════
   EXCEL
═══════════════════════════════ */
function exportarPacientesExcel() {
  if (typeof XLSX === 'undefined') { toast('SheetJS no disponible', 'error'); return; }
  const data = [
    ['nombres','apellidos','dni','edad','sexo','telefono','correo','direccion','emergencia','antecedentes','creado'],
    ...S.pacientes.map(p => [p.nombres,p.apellidos,p.dni||'',p.edad||'',p.sexo||'',p.telefono||'',p.email||'',p.direccion||'',p.emergencia||'',p.antecedentes||'',p.creado||''])
  ];
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = [{wch:20},{wch:20},{wch:12},{wch:8},{wch:8},{wch:14},{wch:28},{wch:30},{wch:28},{wch:40},{wch:22}];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Pacientes');
  XLSX.writeFile(wb, 'pacientes_mendoza_' + new Date().toISOString().split('T')[0] + '.xlsx');
  toast('Excel exportado (' + S.pacientes.length + ' registros)');
}
function importarPacientesExcel(input) {
  const f = input.files[0]; if (!f) return;
  if (typeof XLSX === 'undefined') { toast('SheetJS no disponible', 'error'); return; }
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const wb = XLSX.read(e.target.result, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1 });
      if (!rows.length) { toast('Archivo vacío', 'error'); return; }
      const hdrs = rows[0].map(h => (h || '').toString().toLowerCase().trim());
      const col = name => hdrs.indexOf(name);
      const iNom = col('nombres'), iApe = col('apellidos');
      if (iNom < 0 || iApe < 0) { toast('El archivo debe tener columnas "nombres" y "apellidos"', 'error'); return; }
      const nuevos = [];
      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        const nom = (r[iNom] || '').toString().trim();
        const ape = (r[iApe] || '').toString().trim();
        if (!nom || !ape) continue;
        nuevos.push({
          id: Date.now() + '_' + Math.random().toString(36).slice(2, 7) + '_' + i,
          nombres:     nom,
          apellidos:   ape,
          dni:         col('dni')         >= 0 ? (r[col('dni')]         || '').toString() : '',
          edad:        col('edad')        >= 0 ? (r[col('edad')]        || '').toString() : '',
          sexo:        col('sexo')        >= 0 ? (r[col('sexo')]        || '').toString().toUpperCase().charAt(0) : '',
          telefono:    col('telefono')    >= 0 ? (r[col('telefono')]    || '').toString() : '',
          email:       col('correo')      >= 0 ? (r[col('correo')]      || '').toString() : '',
          direccion:   col('direccion')   >= 0 ? (r[col('direccion')]   || '').toString() : '',
          emergencia:  col('emergencia')  >= 0 ? (r[col('emergencia')]  || '').toString() : '',
          antecedentes:col('antecedentes')>= 0 ? (r[col('antecedentes')]|| '').toString() : '',
          creado: new Date().toISOString()
        });
      }
      if (!nuevos.length) { toast('No se encontraron filas válidas', 'error'); return; }
      if (!confirm(`¿Importar ${nuevos.length} paciente(s) desde Excel?`)) return;
      S.pacientes = [...nuevos, ...S.pacientes];
      addAct(`Excel importado: <strong>${nuevos.length} pacientes</strong>`, 'green');
      save(); renderPacientes(); updateDashboard();
      toast(`${nuevos.length} pacientes importados correctamente`);
    } catch (er) { toast('Error al leer el archivo: ' + er.message, 'error'); }
  };
  reader.readAsArrayBuffer(f);
  input.value = '';
}

function descargarPlantillaExcel() {
  if (typeof XLSX === 'undefined') { toast('SheetJS no disponible', 'error'); return; }
  const data = [
    ['nombres','apellidos','dni','edad','sexo','telefono','correo','direccion','emergencia','antecedentes'],
    ['Juan Carlos','Pérez García','12345678','35','M','999888777','juan@email.com','Av. Lima 123','María García — 999111222 — Esposa','Alérgico a penicilina'],
    ['Ana María','López Torres','87654321','28','F','988777666','ana@email.com','Jr. Cusco 456','Pedro López — 988333444 — Padre','Diabetes tipo 2']
  ];
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = [{wch:18},{wch:18},{wch:12},{wch:7},{wch:7},{wch:14},{wch:26},{wch:28},{wch:30},{wch:35}];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Pacientes');
  XLSX.writeFile(wb, 'plantilla_pacientes.xlsx');
  toast('Plantilla descargada');
}

/* ═══════════════════════════════
   BÚSQUEDA GLOBAL
═══════════════════════════════ */
function globalSearch(q) {
  if (!q.trim()) return;
  gotoPage('pacientes');
  const inp = document.getElementById('pac-search');
  if (inp) { inp.value = q; pacPage = 0; renderPacientes(); }
}

/* ═══════════════════════════════
   PDF — RECETA
═══════════════════════════════ */
function generarPDFReceta(h, p, meds) {
  if (typeof jspdf === 'undefined' && typeof window.jspdf === 'undefined') {
    toast('jsPDF no disponible', 'error'); return;
  }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const d = S.doctor;
  const W = 210, margin = 18;

  // Cabecera azul
  doc.setFillColor(26, 52, 97);
  doc.rect(0, 0, W, 38, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15); doc.setFont('helvetica', 'bold');
  doc.text(d.nombre.toUpperCase(), margin, 13);
  doc.setFontSize(9); doc.setFont('helvetica', 'normal');
  doc.text(d.especialidad + '  ·  ' + d.cmp, margin, 20);
  doc.text('RUC: ' + (d.ruc || '—') + '  ·  ' + (d.dir || ''), margin, 26);
  if (d.tel)   doc.text('Tel: ' + d.tel, margin, 32);

  // Título receta
  doc.setFillColor(37, 99, 235);
  doc.rect(0, 38, W, 10, 'F');
  doc.setFontSize(11); doc.setFont('helvetica', 'bold');
  doc.setTextColor(255, 255, 255);
  doc.text('RECETA MÉDICA', W / 2, 44.5, { align: 'center' });

  let y = 56;
  doc.setTextColor(30, 41, 59);

  // Datos paciente
  doc.setFillColor(239, 246, 255);
  doc.roundedRect(margin, y, W - margin * 2, 20, 3, 3, 'F');
  doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.setTextColor(26, 52, 97);
  doc.text('DATOS DEL PACIENTE', margin + 4, y + 6);
  doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 41, 59); doc.setFontSize(9);
  if (p) {
    doc.text('Paciente: ' + p.nombres + ' ' + p.apellidos, margin + 4, y + 12);
    doc.text('DNI: ' + (p.dni || '—') + '   Edad: ' + (p.edad || '—') + ' años   Sexo: ' + (p.sexo === 'M' ? 'Masculino' : p.sexo === 'F' ? 'Femenino' : '—'), margin + 4, y + 17);
  }
  y += 26;

  // Fecha y diagnóstico
  doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.setTextColor(26, 52, 97);
  doc.text('Fecha:', margin, y); doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 41, 59);
  doc.text(h.fecha || new Date().toLocaleDateString('es-PE'), margin + 18, y);
  doc.setFont('helvetica', 'bold'); doc.setTextColor(26, 52, 97);
  doc.text('Diagnóstico:', margin, y + 6); doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 41, 59);
  doc.text(h.diagnostico || '—', margin + 28, y + 6);
  y += 16;

  // Medicamentos
  doc.setFillColor(26, 52, 97);
  doc.rect(margin, y, W - margin * 2, 7, 'F');
  doc.setFontSize(9); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255);
  doc.text('Rp.   MEDICAMENTOS PRESCRITOS', margin + 4, y + 5);
  y += 10;

  const validMeds = (meds || []).filter(m => (m.medicamento || m.med || '').trim());
  if (!validMeds.length) {
    doc.setFontSize(9); doc.setFont('helvetica', 'italic'); doc.setTextColor(100, 116, 139);
    doc.text('Sin medicamentos prescritos.', margin + 4, y + 6);
    y += 12;
  } else {
    validMeds.forEach((m, i) => {
      if (y > 250) { doc.addPage(); y = 20; }
      const nombre = m.medicamento || m.med || '';
      const dosis  = m.dosis || '';
      const via    = m.via  || 'V.O.';
      const freq   = m.frecuencia || m.freq || '';
      const dur    = m.duracion   || m.dur  || '';
      const inds   = m.indicaciones || ([...(m.inds || []), m.ind || ''].filter(Boolean).join(', '));

      doc.setFillColor(i % 2 === 0 ? 248 : 255, i % 2 === 0 ? 250 : 255, i % 2 === 0 ? 252 : 255);
      doc.rect(margin, y, W - margin * 2, 22, 'F');
      doc.setDrawColor(203, 213, 225);
      doc.rect(margin, y, W - margin * 2, 22, 'S');

      doc.setFillColor(37, 99, 235);
      doc.circle(margin + 5, y + 6, 3.5, 'F');
      doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255);
      doc.text(String(i + 1), margin + 5, y + 7.5, { align: 'center' });

      doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.setTextColor(15, 23, 42);
      doc.text(nombre, margin + 11, y + 7);
      doc.setFontSize(8); doc.setFont('helvetica', 'normal'); doc.setTextColor(71, 85, 105);
      const linea2 = [dosis, via, freq ? 'cada ' + freq : '', dur ? 'por ' + dur : ''].filter(Boolean).join('  —  ');
      doc.text(linea2, margin + 11, y + 13);
      if (inds) {
        doc.setTextColor(37, 99, 235); doc.setFont('helvetica', 'italic');
        doc.text('↳ ' + inds, margin + 11, y + 19);
      }
      y += 25;
    });
  }

  // Próxima cita / indicaciones generales
  if (h.proximaCita || h.tratamiento) {
    y += 4;
    doc.setFillColor(240, 253, 244);
    doc.roundedRect(margin, y, W - margin * 2, 18, 3, 3, 'F');
    doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.setTextColor(5, 150, 105);
    doc.text('INDICACIONES / PRÓXIMO CONTROL', margin + 4, y + 6);
    doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 41, 59);
    const indText = h.tratamiento ? h.tratamiento.slice(0, 120) : '';
    const proxText = h.proximaCita ? 'Próxima cita: ' + h.proximaCita : '';
    if (indText) doc.text(indText, margin + 4, y + 12, { maxWidth: W - margin * 2 - 8 });
    if (proxText) doc.text(proxText, margin + 4, y + (indText ? 17 : 12));
    y += 22;
  }

  // Firma
  y = Math.max(y + 10, 240);
  doc.setDrawColor(203, 213, 225);
  doc.line(W / 2 - 30, y, W / 2 + 30, y);
  doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.setTextColor(26, 52, 97);
  doc.text(d.nombre, W / 2, y + 5, { align: 'center' });
  doc.setFont('helvetica', 'normal'); doc.setTextColor(100, 116, 139);
  doc.text(d.cmp + '  ·  ' + d.especialidad, W / 2, y + 10, { align: 'center' });

  // Pie
  doc.setFillColor(26, 52, 97);
  doc.rect(0, 285, W, 12, 'F');
  doc.setFontSize(7); doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'normal');
  doc.text('Documento generado por Sistema Clínico Dr. Mendoza  ·  ' + new Date().toLocaleString('es-PE'), W / 2, 292, { align: 'center' });

  const nombre = (p ? p.apellidos.replace(/\s/g, '_') : 'paciente') + '_receta_' + (h.fecha || '').replace(/-/g, '') + '.pdf';
  doc.save(nombre);
  toast('Receta PDF generada');
}

/* ═══════════════════════════════
   PDF — BOLETA
═══════════════════════════════ */
function generarPDFBoleta(bol, p) {
  if (typeof window.jspdf === 'undefined') { toast('jsPDF no disponible', 'error'); return; }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [148, 210] });
  const d = S.doctor;
  const W = 148, m = 12;
  const igv  = bol.monto / 1.18 * 0.18;
  const base = bol.monto / 1.18;

  // Cabecera
  doc.setFillColor(26, 52, 97);
  doc.rect(0, 0, W, 32, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(12); doc.setFont('helvetica', 'bold');
  doc.text(d.nombre.toUpperCase(), W / 2, 11, { align: 'center' });
  doc.setFontSize(8); doc.setFont('helvetica', 'normal');
  doc.text(d.especialidad + '  ·  ' + d.cmp, W / 2, 17, { align: 'center' });
  doc.text('RUC: ' + (d.ruc || '—'), W / 2, 22, { align: 'center' });
  doc.text(d.dir || 'Lima, Perú', W / 2, 27, { align: 'center' });

  // Banda boleta
  doc.setFillColor(13, 148, 136);
  doc.rect(0, 32, W, 9, 'F');
  doc.setFontSize(9); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255);
  doc.text('BOLETA DE VENTA ELECTRÓNICA', W / 2, 38, { align: 'center' });

  let y = 47;
  doc.setTextColor(30, 41, 59);
  doc.setFontSize(8); doc.setFont('helvetica', 'bold');
  doc.text('N° ' + bol.id, m, y);
  doc.setFont('helvetica', 'normal');
  doc.text('Fecha: ' + bol.fecha + (bol.hora ? '  ' + bol.hora : ''), W - m, y, { align: 'right' });
  y += 6;

  // Datos cliente
  doc.setFillColor(239, 246, 255);
  doc.roundedRect(m, y, W - m * 2, 20, 2, 2, 'F');
  doc.setFontSize(7); doc.setFont('helvetica', 'bold'); doc.setTextColor(26, 52, 97);
  doc.text('CLIENTE', m + 3, y + 5);
  doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 41, 59); doc.setFontSize(8);
  doc.text('Nombre: ' + (p ? p.nombres + ' ' + p.apellidos : '—'), m + 3, y + 11);
  doc.text('DNI: ' + (p?.dni || '—') + '   Pago: ' + (bol.tipoPago || 'Efectivo') + '   Moneda: SOL', m + 3, y + 17);
  y += 24;

  // Tabla ítems
  doc.setFillColor(26, 52, 97);
  doc.rect(m, y, W - m * 2, 7, 'F');
  doc.setFontSize(7); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255);
  doc.text('CÓD.', m + 2, y + 4.5);
  doc.text('DESCRIPCIÓN', m + 18, y + 4.5);
  doc.text('CANT.', W - m - 28, y + 4.5);
  doc.text('PRECIO', W - m - 10, y + 4.5);
  y += 7;

  doc.setFillColor(248, 250, 252);
  doc.rect(m, y, W - m * 2, 14, 'F');
  doc.setFontSize(8); doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 41, 59);
  doc.text('331274', m + 2, y + 6);
  doc.text('Atención Médica', m + 18, y + 5);
  doc.setFontSize(7); doc.setTextColor(100, 116, 139);
  doc.text(bol.diagnostico || '', m + 18, y + 10, { maxWidth: W - m * 2 - 50 });
  doc.setFontSize(8); doc.setTextColor(30, 41, 59);
  doc.text('1.00', W - m - 24, y + 6);
  doc.setFont('helvetica', 'bold');
  doc.text('S/ ' + parseFloat(bol.monto).toFixed(2), W - m - 2, y + 6, { align: 'right' });
  y += 17;

  // Totales
  doc.setDrawColor(203, 213, 225);
  doc.line(m, y, W - m, y); y += 4;
  doc.setFontSize(8); doc.setFont('helvetica', 'normal'); doc.setTextColor(71, 85, 105);
  doc.text('Valor Venta Gravada:', m, y + 5);
  doc.text('S/ ' + base.toFixed(2), W - m, y + 5, { align: 'right' });
  doc.text('IGV (18%):', m, y + 11);
  doc.text('S/ ' + igv.toFixed(2), W - m, y + 11, { align: 'right' });

  doc.setFillColor(26, 52, 97);
  doc.rect(m, y + 14, W - m * 2, 9, 'F');
  doc.setFontSize(9); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255);
  doc.text('IMPORTE TOTAL:', m + 3, y + 20);
  doc.text('S/ ' + parseFloat(bol.monto).toFixed(2), W - m - 2, y + 20, { align: 'right' });
  y += 26;

  doc.setFontSize(7); doc.setFont('helvetica', 'italic'); doc.setTextColor(71, 85, 105);
  doc.text(montoALetras(bol.monto), W / 2, y, { align: 'center' });
  y += 10;

  // Firma
  doc.setDrawColor(203, 213, 225);
  doc.line(W / 2 - 22, y + 8, W / 2 + 22, y + 8);
  doc.setFontSize(7); doc.setFont('helvetica', 'bold'); doc.setTextColor(26, 52, 97);
  doc.text(d.nombre, W / 2, y + 13, { align: 'center' });
  doc.setFont('helvetica', 'normal'); doc.setTextColor(100, 116, 139);
  doc.text(d.cmp, W / 2, y + 18, { align: 'center' });

  // Pie
  doc.setFillColor(26, 52, 97);
  doc.rect(0, 200, W, 10, 'F');
  doc.setFontSize(6); doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'normal');
  doc.text('Sistema Clínico Dr. Mendoza  ·  ' + new Date().toLocaleString('es-PE'), W / 2, 206, { align: 'center' });

  doc.save('boleta_' + bol.id + '.pdf');
  toast('Boleta PDF generada');
}

/* ═══════════════════════════════
   PDF — COMPLETO (consulta + boleta)
═══════════════════════════════ */
function generarPDFCompletoPaciente(h, p, meds, precio, bol) {
  if (typeof window.jspdf === 'undefined') { toast('jsPDF no disponible', 'error'); return; }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const d = S.doctor;
  const W = 210, mg = 18;

  const addHeader = (title) => {
    doc.setFillColor(26, 52, 97);
    doc.rect(0, 0, W, 38, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(15); doc.setFont('helvetica', 'bold');
    doc.text(d.nombre.toUpperCase(), mg, 13);
    doc.setFontSize(9); doc.setFont('helvetica', 'normal');
    doc.text(d.especialidad + '  ·  ' + d.cmp, mg, 20);
    doc.text('RUC: ' + (d.ruc || '—') + '  ·  ' + (d.dir || ''), mg, 26);
    doc.setFillColor(37, 99, 235);
    doc.rect(0, 38, W, 10, 'F');
    doc.setFontSize(11); doc.setFont('helvetica', 'bold');
    doc.text(title, W / 2, 44.5, { align: 'center' });
  };

  const addSectionTitle = (doc, text, y, color = [26, 52, 97]) => {
    doc.setFillColor(...color);
    doc.rect(mg, y, W - mg * 2, 7, 'F');
    doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255);
    doc.text(text, mg + 4, y + 5);
    return y + 9;
  };

  // === PÁGINA 1: INFORME CLÍNICO ===
  addHeader('INFORME CLÍNICO DE CONSULTA');
  let y = 56;
  doc.setTextColor(30, 41, 59);

  // Paciente
  doc.setFillColor(239, 246, 255);
  doc.roundedRect(mg, y, W - mg * 2, 24, 3, 3, 'F');
  doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.setTextColor(26, 52, 97);
  doc.text('DATOS DEL PACIENTE', mg + 4, y + 6);
  doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 41, 59); doc.setFontSize(9);
  if (p) {
    doc.text('Nombre: ' + p.nombres + ' ' + p.apellidos, mg + 4, y + 12);
    doc.text('DNI: ' + (p.dni || '—') + '   Edad: ' + (p.edad || '—') + ' años   Sexo: ' + (p.sexo === 'M' ? 'Masculino' : p.sexo === 'F' ? 'Femenino' : '—'), mg + 4, y + 18);
    if (p.telefono) doc.text('Tel: ' + p.telefono + (p.email ? '   Email: ' + p.email : ''), mg + 4, y + 23);
  }
  y += 30;

  // Fecha y tipo
  doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.setTextColor(26, 52, 97);
  doc.text('Fecha:', mg, y);
  doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 41, 59);
  doc.text((h.fecha || '') + (h.hora ? '  Hora: ' + h.hora : ''), mg + 16, y);
  const tipoLabel = h.tipo === 'virtual' ? '📹 Consulta Virtual' : '📋 Presencial';
  doc.setFont('helvetica', 'bold'); doc.setTextColor(37, 99, 235);
  doc.text(tipoLabel, W - mg, y, { align: 'right' });
  y += 8;

  // Signos vitales
  const v = h.vitales || {};
  const vItems = [
    v.pa   && { l: 'P. Arterial', v: v.pa,   u: 'mmHg' },
    v.fc   && { l: 'F. Cardíaca', v: v.fc,   u: 'lpm'  },
    v.sat  && { l: 'SatO₂',      v: v.sat,  u: '%'    },
    v.fr   && { l: 'F. Respir.', v: v.fr,   u: 'rpm'  },
    v.temp && { l: 'Temp.',       v: v.temp, u: '°C'   },
    v.peso && { l: 'Peso',        v: v.peso, u: 'kg'   },
    v.talla&& { l: 'Talla',       v: v.talla,u: 'm'    },
    v.imc  && { l: 'IMC',         v: v.imc,  u: 'kg/m²'}
  ].filter(Boolean);

  if (vItems.length) {
    y = addSectionTitle(doc, 'SIGNOS VITALES', y);
    const cols = 4, boxW = (W - mg * 2) / cols, boxH = 16;
    vItems.forEach((vi, i) => {
      const bx = mg + (i % cols) * boxW;
      const by = y + Math.floor(i / cols) * (boxH + 2);
      doc.setFillColor(i % 2 === 0 ? 239 : 248, i % 2 === 0 ? 246 : 250, i % 2 === 0 ? 255 : 252);
      doc.roundedRect(bx, by, boxW - 2, boxH, 2, 2, 'F');
      doc.setFontSize(7); doc.setFont('helvetica', 'bold'); doc.setTextColor(100, 116, 139);
      doc.text(vi.l, bx + boxW / 2 - 1, by + 5, { align: 'center' });
      doc.setFontSize(11); doc.setFont('helvetica', 'bold'); doc.setTextColor(37, 99, 235);
      doc.text(String(vi.v), bx + boxW / 2 - 1, by + 11, { align: 'center' });
      doc.setFontSize(6); doc.setFont('helvetica', 'normal'); doc.setTextColor(148, 163, 184);
      doc.text(vi.u, bx + boxW / 2 - 1, by + 15, { align: 'center' });
    });
    y += Math.ceil(vItems.length / cols) * (boxH + 2) + 4;
  }

  // Campos clínicos
  const campos = [
    { lbl: 'MOTIVO DE CONSULTA',      val: h.motivo },
    { lbl: 'RELATO CRONOLÓGICO',      val: h.relatoCronologico },
    { lbl: 'SÍNTOMAS Y SIGNOS',       val: h.sintomas },
    { lbl: 'DIAGNÓSTICO',             val: h.diagnostico, bold: true },
    { lbl: 'TRATAMIENTO',             val: h.tratamiento },
    { lbl: 'OBSERVACIONES CLÍNICAS',  val: h.observaciones },
    { lbl: 'EVOLUCIÓN',               val: h.evolucion },
    { lbl: 'PRÓXIMA CITA',            val: h.proximaCita },
  ];

  campos.forEach(c => {
    if (!c.val) return;
    if (y > 258) { doc.addPage(); addHeader('INFORME CLÍNICO (cont.)'); y = 56; }
    y = addSectionTitle(doc, c.lbl, y);
    doc.setFontSize(9); doc.setFont('helvetica', c.bold ? 'bold' : 'normal');
    doc.setTextColor(c.bold ? 26 : 30, c.bold ? 52 : 41, c.bold ? 97 : 59);
    const lines = doc.splitTextToSize(c.val, W - mg * 2 - 6);
    doc.text(lines, mg + 3, y + 1);
    y += lines.length * 5 + 5;
  });

  // Gravedad
  if (h.gravedad) {
    if (y > 265) { doc.addPage(); addHeader('INFORME CLÍNICO (cont.)'); y = 56; }
    const gevColors = { leve: [22,163,74], moderado: [202,138,4], grave: [234,88,12], critico: [220,38,38] };
    const gc = gevColors[h.gravedad] || gevColors.leve;
    doc.setFillColor(...gc);
    doc.roundedRect(mg, y, 60, 10, 2, 2, 'F');
    doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255);
    doc.text('Gravedad: ' + h.gravedad.toUpperCase(), mg + 4, y + 6.5);
    y += 14;
  }

  // Meet link si es virtual
  if (h.tipo === 'virtual' && h.meetLink) {
    if (y > 265) { doc.addPage(); addHeader('INFORME CLÍNICO (cont.)'); y = 56; }
    doc.setFillColor(237, 233, 254);
    doc.roundedRect(mg, y, W - mg * 2, 10, 2, 2, 'F');
    doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.setTextColor(109, 40, 217);
    doc.text('Enlace videollamada: ', mg + 4, y + 6.5);
    doc.setFont('helvetica', 'normal');
    doc.text(h.meetLink, mg + 44, y + 6.5);
    y += 14;
  }

  // Firma página 1
  y = Math.max(y + 8, 252);
  doc.setDrawColor(203, 213, 225);
  doc.line(W / 2 - 30, y, W / 2 + 30, y);
  doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.setTextColor(26, 52, 97);
  doc.text(d.nombre, W / 2, y + 5, { align: 'center' });
  doc.setFont('helvetica', 'normal'); doc.setTextColor(100, 116, 139); doc.setFontSize(7);
  doc.text(d.cmp + '  ·  ' + d.especialidad, W / 2, y + 10, { align: 'center' });

  // Pie pág 1
  doc.setFillColor(26, 52, 97);
  doc.rect(0, 285, W, 12, 'F');
  doc.setFontSize(7); doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'normal');
  doc.text('Sistema Clínico Dr. Mendoza  ·  Generado: ' + new Date().toLocaleString('es-PE'), W / 2, 292, { align: 'center' });

  // === PÁGINA 2: RECETA ===
  const validMeds = (meds || []).filter(m => ((m.medicamento || m.med || '')).trim());
  if (validMeds.length) {
    doc.addPage();
    addHeader('RECETA MÉDICA');
    y = 56;
    doc.setTextColor(30, 41, 59);

    // Paciente compacto
    doc.setFillColor(239, 246, 255);
    doc.roundedRect(mg, y, W - mg * 2, 14, 3, 3, 'F');
    doc.setFontSize(8); doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 41, 59);
    if (p) doc.text('Paciente: ' + p.nombres + ' ' + p.apellidos + (p.dni ? '  DNI: ' + p.dni : '') + (h.fecha ? '  Fecha: ' + h.fecha : ''), mg + 4, y + 9);
    y += 18;

    y = addSectionTitle(doc, 'Rp.   MEDICAMENTOS', y);

    validMeds.forEach((m, i) => {
      if (y > 252) { doc.addPage(); addHeader('RECETA (cont.)'); y = 56; }
      const nombre = m.medicamento || m.med || '';
      const dosis  = m.dosis || '';
      const via    = m.via || 'V.O.';
      const freq   = m.frecuencia || m.freq || '';
      const dur    = m.duracion   || m.dur  || '';
      const inds   = m.indicaciones || ([...(m.inds || []), m.ind || ''].filter(Boolean).join(', '));

      doc.setFillColor(i % 2 === 0 ? 248 : 255, i % 2 === 0 ? 250 : 255, i % 2 === 0 ? 252 : 255);
      doc.rect(mg, y, W - mg * 2, 23, 'F');
      doc.setDrawColor(226, 232, 240);
      doc.rect(mg, y, W - mg * 2, 23, 'S');

      doc.setFillColor(37, 99, 235);
      doc.circle(mg + 5, y + 7, 3.5, 'F');
      doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255);
      doc.text(String(i + 1), mg + 5, y + 8.5, { align: 'center' });

      doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.setTextColor(15, 23, 42);
      doc.text(nombre, mg + 12, y + 8);
      doc.setFontSize(8); doc.setFont('helvetica', 'normal'); doc.setTextColor(71, 85, 105);
      const l2 = [dosis, via, freq ? 'cada ' + freq : '', dur ? 'por ' + dur : ''].filter(Boolean).join('  —  ');
      doc.text(l2, mg + 12, y + 14);
      if (inds) {
        doc.setTextColor(37, 99, 235); doc.setFont('helvetica', 'italic');
        doc.text('↳ ' + inds, mg + 12, y + 20);
      }
      y += 26;
    });

    // Firma receta
    y = Math.max(y + 8, 252);
    doc.setDrawColor(203, 213, 225);
    doc.line(W / 2 - 30, y, W / 2 + 30, y);
    doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.setTextColor(26, 52, 97);
    doc.text(d.nombre, W / 2, y + 5, { align: 'center' });
    doc.setFont('helvetica', 'normal'); doc.setTextColor(100, 116, 139); doc.setFontSize(7);
    doc.text(d.cmp + '  ·  ' + d.especialidad, W / 2, y + 10, { align: 'center' });

    doc.setFillColor(26, 52, 97);
    doc.rect(0, 285, W, 12, 'F');
    doc.setFontSize(7); doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'normal');
    doc.text('Sistema Clínico Dr. Mendoza  ·  Generado: ' + new Date().toLocaleString('es-PE'), W / 2, 292, { align: 'center' });
  }

  // === PÁGINA 3: BOLETA (si existe) ===
  if (bol) {
    doc.addPage();
    const igv  = bol.monto / 1.18 * 0.18;
    const base = bol.monto / 1.18;
    addHeader('BOLETA DE VENTA ELECTRÓNICA');
    y = 56;
    doc.setTextColor(30, 41, 59);
    doc.setFontSize(9); doc.setFont('helvetica', 'bold');
    doc.text('N° ' + bol.id, mg, y);
    doc.setFont('helvetica', 'normal');
    doc.text('Fecha: ' + bol.fecha + (bol.hora ? '  ' + bol.hora : ''), W - mg, y, { align: 'right' });
    y += 8;

    doc.setFillColor(239, 246, 255);
    doc.roundedRect(mg, y, W - mg * 2, 22, 3, 3, 'F');
    doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.setTextColor(26, 52, 97);
    doc.text('CLIENTE', mg + 4, y + 6);
    doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 41, 59); doc.setFontSize(9);
    if (p) {
      doc.text('Nombre: ' + p.nombres + ' ' + p.apellidos, mg + 4, y + 12);
      doc.text('DNI: ' + (p.dni || '—') + '   Pago: ' + (bol.tipoPago || 'Efectivo') + '   Moneda: SOL', mg + 4, y + 18);
    }
    y += 26;

    // Tabla
    doc.setFillColor(26, 52, 97);
    doc.rect(mg, y, W - mg * 2, 8, 'F');
    doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255);
    doc.text('CÓD.', mg + 4, y + 5.5);
    doc.text('DESCRIPCIÓN', mg + 28, y + 5.5);
    doc.text('CANT.', W - mg - 36, y + 5.5);
    doc.text('PRECIO', W - mg - 10, y + 5.5);
    y += 8;

    doc.setFillColor(248, 250, 252);
    doc.rect(mg, y, W - mg * 2, 16, 'F');
    doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 41, 59);
    doc.text('331274', mg + 4, y + 7);
    doc.text('Atención Médica', mg + 28, y + 6);
    doc.setFontSize(7); doc.setTextColor(100, 116, 139);
    doc.text(bol.diagnostico || '', mg + 28, y + 12, { maxWidth: 100 });
    doc.setFontSize(9); doc.setTextColor(30, 41, 59);
    doc.text('1.00', W - mg - 32, y + 7);
    doc.setFont('helvetica', 'bold');
    doc.text('S/ ' + parseFloat(bol.monto).toFixed(2), W - mg - 2, y + 7, { align: 'right' });
    y += 19;

    doc.setDrawColor(203, 213, 225);
    doc.line(mg, y, W - mg, y); y += 5;
    doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.setTextColor(71, 85, 105);
    doc.text('Valor Venta Gravada:', mg, y + 5);
    doc.text('S/ ' + base.toFixed(2), W - mg, y + 5, { align: 'right' });
    doc.text('IGV (18%):', mg, y + 12);
    doc.text('S/ ' + igv.toFixed(2), W - mg, y + 12, { align: 'right' });

    doc.setFillColor(13, 148, 136);
    doc.rect(mg, y + 15, W - mg * 2, 11, 'F');
    doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255);
    doc.text('IMPORTE TOTAL:', mg + 4, y + 22);
    doc.text('S/ ' + parseFloat(bol.monto).toFixed(2), W - mg - 2, y + 22, { align: 'right' });
    y += 30;

    doc.setFontSize(8); doc.setFont('helvetica', 'italic'); doc.setTextColor(71, 85, 105);
    doc.text(montoALetras(bol.monto), W / 2, y, { align: 'center' });
    y += 14;

    doc.setDrawColor(203, 213, 225);
    doc.line(W / 2 - 30, y, W / 2 + 30, y);
    doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.setTextColor(26, 52, 97);
    doc.text(d.nombre, W / 2, y + 5, { align: 'center' });
    doc.setFont('helvetica', 'normal'); doc.setTextColor(100, 116, 139); doc.setFontSize(7);
    doc.text(d.cmp + '  ·  ' + d.especialidad, W / 2, y + 10, { align: 'center' });

    doc.setFillColor(26, 52, 97);
    doc.rect(0, 285, W, 12, 'F');
    doc.setFontSize(7); doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'normal');
    doc.text('Sistema Clínico Dr. Mendoza  ·  Generado: ' + new Date().toLocaleString('es-PE'), W / 2, 292, { align: 'center' });
  }

  const nombre = (p ? p.apellidos.replace(/\s/g, '_') : 'paciente') + '_consulta_' + (h.fecha || '').replace(/-/g, '') + '.pdf';
  doc.save(nombre);
  toast('PDF completo generado (' + doc.getNumberOfPages() + ' páginas)');
}

/* ═══════════════════════════════
   PDF — HISTORIAL COMPLETO PACIENTE
═══════════════════════════════ */
function generarPDFPaciente() {
  if (!currentPacId) return;
  const p = S.pacientes.find(x => x.id === currentPacId); if (!p) return;
  const hists = S.historial.filter(h => h.pacienteId === currentPacId).sort((a, b) => b.fecha > a.fecha ? 1 : -1);
  if (!hists.length) { toast('Sin consultas para generar historial', 'warn'); return; }

  if (typeof window.jspdf === 'undefined') { toast('jsPDF no disponible', 'error'); return; }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const d = S.doctor;
  const W = 210, mg = 18;

  // Portada
  doc.setFillColor(26, 52, 97);
  doc.rect(0, 0, W, 45, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14); doc.setFont('helvetica', 'bold');
  doc.text(d.nombre.toUpperCase(), mg, 14);
  doc.setFontSize(9); doc.setFont('helvetica', 'normal');
  doc.text(d.especialidad + '  ·  ' + d.cmp, mg, 21);
  doc.text('RUC: ' + (d.ruc || '—') + '  ·  ' + (d.dir || ''), mg, 27);
  doc.setFillColor(13, 148, 136);
  doc.rect(0, 45, W, 11, 'F');
  doc.setFontSize(11); doc.setFont('helvetica', 'bold');
  doc.text('HISTORIAL CLÍNICO COMPLETO DEL PACIENTE', W / 2, 52, { align: 'center' });

  let y = 64;
  doc.setFillColor(239, 246, 255);
  doc.roundedRect(mg, y, W - mg * 2, 28, 3, 3, 'F');
  doc.setFontSize(13); doc.setFont('helvetica', 'bold'); doc.setTextColor(26, 52, 97);
  doc.text(p.nombres.toUpperCase() + ' ' + p.apellidos.toUpperCase(), mg + 4, y + 10);
  doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 41, 59);
  doc.text('DNI: ' + (p.dni || '—') + '   Edad: ' + (p.edad || '—') + ' años   Sexo: ' + (p.sexo === 'M' ? 'Masculino' : p.sexo === 'F' ? 'Femenino' : '—'), mg + 4, y + 18);
  doc.text('Tel: ' + (p.telefono || '—') + '   Email: ' + (p.email || '—'), mg + 4, y + 24);
  y += 32;

  doc.setFontSize(9); doc.setFont('helvetica', 'bold'); doc.setTextColor(26, 52, 97);
  doc.text('Total de consultas: ' + hists.length, mg, y);
  doc.setFont('helvetica', 'normal'); doc.setTextColor(100, 116, 139);
  doc.text('Generado: ' + new Date().toLocaleString('es-PE'), W - mg, y, { align: 'right' });
  y += 10;

  hists.forEach((h, idx) => {
    if (y > 252 || idx === 0 && y > 200) { if (idx > 0) { doc.addPage(); y = 20; } }
    if (y > 252) { doc.addPage(); y = 20; }

    doc.setFillColor(26, 52, 97);
    doc.rect(mg, y, W - mg * 2, 8, 'F');
    doc.setFontSize(9); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255);
    doc.text('CONSULTA ' + (idx + 1) + '  —  ' + h.fecha + (h.hora ? '  ' + h.hora : '') + (h.tipo === 'virtual' ? '  [VIRTUAL]' : ''), mg + 4, y + 5.5);
    y += 10;

    const rows = [
      h.motivo       && ['Motivo', h.motivo],
      h.diagnostico  && ['Diagnóstico', h.diagnostico],
      h.tratamiento  && ['Tratamiento', h.tratamiento],
      h.observaciones&& ['Observaciones', h.observaciones],
      h.evolucion    && ['Evolución', h.evolucion],
      h.proximaCita  && ['Próxima cita', h.proximaCita],
    ].filter(Boolean);

    rows.forEach(([lbl, val]) => {
      if (y > 270) { doc.addPage(); y = 20; }
      doc.setFontSize(7); doc.setFont('helvetica', 'bold'); doc.setTextColor(100, 116, 139);
      doc.text(lbl + ':', mg + 2, y + 4);
      doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 41, 59); doc.setFontSize(8);
      const lines = doc.splitTextToSize(val, W - mg * 2 - 38);
      doc.text(lines, mg + 32, y + 4);
      y += lines.length * 4.5 + 3;
    });

    const v = h.vitales || {};
    const vt = [v.pa && 'PA: ' + v.pa, v.fc && 'FC: ' + v.fc, v.sat && 'SatO₂: ' + v.sat, v.temp && 'T°: ' + v.temp, v.peso && 'Peso: ' + v.peso + 'kg', v.imc && 'IMC: ' + v.imc].filter(Boolean);
    if (vt.length) {
      if (y > 270) { doc.addPage(); y = 20; }
      doc.setFontSize(7); doc.setFont('helvetica', 'italic'); doc.setTextColor(71, 85, 105);
      doc.text('Vitales: ' + vt.join('  ·  '), mg + 2, y + 4);
      y += 7;
    }

    const sv = h.gravedad;
    if (sv) {
      const gc = { leve:[22,163,74], moderado:[202,138,4], grave:[234,88,12], critico:[220,38,38] }[sv] || [22,163,74];
      doc.setFillColor(...gc);
      doc.roundedRect(mg, y, 40, 6, 1, 1, 'F');
      doc.setFontSize(7); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255);
      doc.text(sv.toUpperCase(), mg + 4, y + 4.2);
      y += 9;
    }
    y += 6;
  });

  // Pie final
  doc.setFillColor(26, 52, 97);
  doc.rect(0, 285, W, 12, 'F');
  doc.setFontSize(7); doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'normal');
  doc.text('Sistema Clínico Dr. Mendoza  ·  Generado: ' + new Date().toLocaleString('es-PE'), W / 2, 292, { align: 'center' });

  doc.save(p.apellidos.replace(/\s/g, '_') + '_historial_completo.pdf');
  toast('Historial PDF generado (' + doc.getNumberOfPages() + ' páginas)');
}

/* ═══════════════════════════════
   PDF — FINANZAS
═══════════════════════════════ */
function exportarFinanzasPDF() {
  if (typeof window.jspdf === 'undefined') { toast('jsPDF no disponible', 'error'); return; }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const d = S.doctor;
  const W = 297, mg = 14;
  const cobros = filtrarPorPeriodo(S.cobros, finPeriodo).sort((a, b) => b.fecha > a.fecha ? 1 : -1);
  const total  = cobros.reduce((a, c) => a + (parseFloat(c.monto) || 0), 0);

  doc.setFillColor(26, 52, 97);
  doc.rect(0, 0, W, 22, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(13); doc.setFont('helvetica', 'bold');
  doc.text('REPORTE DE CAJA  —  ' + d.nombre.toUpperCase(), mg, 11);
  doc.setFontSize(8); doc.setFont('helvetica', 'normal');
  doc.text(d.especialidad + '  RUC: ' + (d.ruc || '—') + '  Generado: ' + new Date().toLocaleString('es-PE'), mg, 17);

  let y = 28;
  doc.setFontSize(9); doc.setFont('helvetica', 'bold'); doc.setTextColor(26, 52, 97);
  doc.text('Total período: S/ ' + total.toFixed(2) + '  (' + cobros.length + ' cobros)', mg, y);
  y += 8;

  // Encabezados tabla
  const cols = [['FECHA', 30], ['PACIENTE', 70], ['TIPO PAGO', 35], ['BOLETA', 30], ['MONTO', 25]];
  let x = mg;
  doc.setFillColor(26, 52, 97);
  doc.rect(mg, y, W - mg * 2, 8, 'F');
  doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255);
  cols.forEach(([lbl, w]) => { doc.text(lbl, x + 2, y + 5.5); x += w; });
  y += 8;

  cobros.forEach((c, i) => {
    if (y > 185) { doc.addPage(); y = 20; }
    const p = S.pacientes.find(x => x.id === c.pacienteId);
    const bol = S.boletas.find(b => b.cobroId === c.id);
    doc.setFillColor(i % 2 === 0 ? 248 : 255, i % 2 === 0 ? 250 : 255, i % 2 === 0 ? 252 : 255);
    doc.rect(mg, y, W - mg * 2, 7, 'F');
    doc.setFontSize(8); doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 41, 59);
    x = mg;
    const row = [
      c.fecha + (c.hora ? ' ' + c.hora : ''),
      p ? p.nombres + ' ' + p.apellidos : '—',
      c.tipoPago || 'Efectivo',
      bol ? bol.id : '—',
      'S/ ' + parseFloat(c.monto).toFixed(2)
    ];
    cols.forEach(([, w], idx) => {
      doc.text(row[idx].slice(0, Math.floor(w / 2.2)), x + 2, y + 5);
      x += w;
    });
    y += 7;
  });

  // Total
  y += 4;
  doc.setFillColor(13, 148, 136);
  doc.rect(mg, y, W - mg * 2, 9, 'F');
  doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255);
  doc.text('TOTAL DEL PERÍODO:', mg + 4, y + 6);
  doc.text('S/ ' + total.toFixed(2), W - mg - 4, y + 6, { align: 'right' });

  doc.save('finanzas_mendoza_' + new Date().toISOString().split('T')[0] + '.pdf');
  toast('Reporte finanzas exportado');
}

/* ═══════════════════════════════
   PDF — REPORTE GENERAL
═══════════════════════════════ */
function exportarReportePDF() {
  if (typeof window.jspdf === 'undefined') { toast('jsPDF no disponible', 'error'); return; }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const d = S.doctor;
  const W = 210, mg = 18;

  doc.setFillColor(26, 52, 97);
  doc.rect(0, 0, W, 42, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14); doc.setFont('helvetica', 'bold');
  doc.text(d.nombre.toUpperCase(), mg, 14);
  doc.setFontSize(9); doc.setFont('helvetica', 'normal');
  doc.text(d.especialidad + '  ·  ' + d.cmp, mg, 21);
  doc.setFillColor(13, 148, 136);
  doc.rect(0, 42, W, 11, 'F');
  doc.setFontSize(11); doc.setFont('helvetica', 'bold');
  doc.text('REPORTE ESTADÍSTICO GENERAL', W / 2, 49, { align: 'center' });

  let y = 60;
  doc.setFontSize(8); doc.setFont('helvetica', 'normal'); doc.setTextColor(100, 116, 139);
  doc.text('Generado: ' + new Date().toLocaleString('es-PE'), W - mg, y, { align: 'right' });
  y += 8;

  // Métricas
  const total = S.cobros.reduce((a, c) => a + (parseFloat(c.monto) || 0), 0);
  const stats = [
    ['Pacientes registrados', S.pacientes.length],
    ['Total de consultas', S.historial.length],
    ['Recetas emitidas', S.recetas.length],
    ['Boletas emitidas', S.boletas.length],
    ['Ingresos totales', 'S/ ' + total.toFixed(2)],
  ];

  const bw = (W - mg * 2 - 12) / 3;
  stats.forEach((s, i) => {
    const bx = mg + (i % 3) * (bw + 6);
    const by = y + Math.floor(i / 3) * 26;
    doc.setFillColor(239, 246, 255);
    doc.roundedRect(bx, by, bw, 22, 3, 3, 'F');
    doc.setFontSize(14); doc.setFont('helvetica', 'bold'); doc.setTextColor(37, 99, 235);
    doc.text(String(s[1]), bx + bw / 2, by + 13, { align: 'center' });
    doc.setFontSize(7); doc.setFont('helvetica', 'normal'); doc.setTextColor(100, 116, 139);
    doc.text(s[0], bx + bw / 2, by + 19, { align: 'center' });
  });
  y += Math.ceil(stats.length / 3) * 26 + 8;

  // Top diagnósticos
  const freq = {};
  S.historial.forEach(h => { if (h.diagnostico) freq[h.diagnostico] = (freq[h.diagnostico] || 0) + 1; });
  const sorted = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 8);
  if (sorted.length) {
    doc.setFillColor(26, 52, 97);
    doc.rect(mg, y, W - mg * 2, 8, 'F');
    doc.setFontSize(9); doc.setFont('helvetica', 'bold'); doc.setTextColor(255, 255, 255);
    doc.text('DIAGNÓSTICOS MÁS FRECUENTES', mg + 4, y + 5.5);
    y += 10;
    const max = sorted[0][1];
    sorted.forEach(([k, v], i) => {
      if (y > 270) { doc.addPage(); y = 20; }
      doc.setFillColor(i % 2 === 0 ? 248 : 255, i % 2 === 0 ? 250 : 255, i % 2 === 0 ? 252 : 255);
      doc.rect(mg, y, W - mg * 2, 7, 'F');
      doc.setFontSize(8); doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 41, 59);
      doc.text(k.slice(0, 55), mg + 3, y + 4.8);
      const barW = Math.round((W - mg * 2 - 80) * v / max);
      doc.setFillColor(37, 99, 235);
      doc.rect(W - mg - 45, y + 1.5, barW, 4, 'F');
      doc.setFont('helvetica', 'bold'); doc.setTextColor(26, 52, 97);
      doc.text(String(v), W - mg - 2, y + 4.8, { align: 'right' });
      y += 7;
    });
  }

  doc.setFillColor(26, 52, 97);
  doc.rect(0, 285, W, 12, 'F');
  doc.setFontSize(7); doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'normal');
  doc.text('Sistema Clínico Dr. Mendoza  ·  Generado: ' + new Date().toLocaleString('es-PE'), W / 2, 292, { align: 'center' });

  doc.save('reporte_estadistico_' + new Date().toISOString().split('T')[0] + '.pdf');
  toast('Reporte PDF generado');
}

/* ═══════════════════════════════
   ARRANQUE
═══════════════════════════════ */
document.addEventListener('DOMContentLoaded', () => {
  if (S.loggedIn) {
    document.getElementById('login-screen').style.display = 'none';
    document.getElementById('app').style.display = 'flex';
    initApp();
  }
});