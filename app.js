'use strict';
/* Pantallas de Flor Sobrante. El formato visual sale de la app de muestreo (estilos.css). */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const fi = n => new Intl.NumberFormat('es-EC').format(n);
const rm = n => fi(n) + (Number(n) === 1 ? ' ramo' : ' ramos');
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const nuevoId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const DEMO = !CONFIG.API_URL || (location.hostname === 'localhost' && location.search.includes('demo'));   // ?demo en esta PC: no toca el servidor
const PRE = DEMO ? 'flor_sobrante_demo_' : 'flor_sobrante_';   // prefijo propio: no choca con otras apps del mismo sitio
const MOTIVOS = ['Sobrante de pedido', 'Pedido cancelado', 'Rechazo/devolución', 'Sobreproducción de tinturado', 'Ajuste de conteo'];
const DESTINOS = ['Pedido / venta', 'Reproceso', 'Desecho', 'Ajuste de conteo'];

const leer = (k, def) => { try { return JSON.parse(localStorage.getItem(PRE + k)) ?? def; } catch (e) { return def; } };
const escribir = (k, v) => { try { localStorage.setItem(PRE + k, JSON.stringify(v)); return true; } catch (e) { toast('Este celular no está guardando datos', 'bad'); return false; } };

/* ---------- Sesión ---------- */
const S = {modulo: null, finca: null, nombre: leer('nombre', ''), pin: '', tab: null};
let F = null;        // formulario de ingreso
let E = null;        // formulario de egreso
let CACHE = {};      // últimas respuestas del servidor
let CARGA = 0;       // descarta respuestas de pantallas que ya no se ven

const CLAVES_PRUEBA = {saca: '0000', control: '1111'};
const ROLES = {ing: 'registra', ctl: 'control', cf: 'saca'};
const rolActual = () => ROLES[S.modulo];
/* ---------- Servidor (real o de prueba) ---------- */
const almacenDemo = {
  leer: () => leer('movimientos', []),
  agregar(f) { escribir('movimientos', this.leer().concat(f)); },
  actualizar(id, c) { escribir('movimientos', this.leer().map(f => f.id === id ? Object.assign(f, c) : f)); },
  clientes: () => ['Cliente de prueba A', 'Cliente de prueba B']
};
async function api(pedido) {
  if (DEMO) {
    const d = new Date(), ahora = `${ymd(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    return Logica.atender(pedido, almacenDemo, {hoy: ymd(d), ahora, claveValida: (p, rol) => p === CLAVES_PRUEBA[rol] ? 'OK' : 'MAL'});
  }
  const corte = new AbortController(), t = setTimeout(() => corte.abort(), 30000);
  try {
    const r = await fetch(CONFIG.API_URL, {method: 'POST', headers: {'Content-Type': 'text/plain;charset=UTF-8'}, body: JSON.stringify(pedido), redirect: 'follow', credentials: 'omit', signal: corte.signal});
    return await r.json();
  } catch (e) {
    return {ok: false, codigo: 'SIN_RED', error: navigator.onLine === false ? 'Sin internet' : 'El servidor no respondió'};
  } finally { clearTimeout(t); }
}
const conSesion = extra => Object.assign({finca: S.finca, responsable: S.nombre, rol: rolActual(), pin: S.pin}, extra);

/* ---------- Cola de ingresos (sin señal) ---------- */
const cola = () => leer('cola', []);
let enviando = false;
async function enviarCola() {
  if (enviando) return;
  enviando = true;
  let cambio = false;
  try {
    for (const p of cola()) {
      const r = await api(p);
      if (r.ok) { escribir('cola', cola().filter(x => x.op_id !== p.op_id)); cambio = true; continue; }
      if (r.codigo === 'DATOS') {   // el servidor nunca lo va a aceptar: se aparta para no tapar a los demás
        escribir('rechazados', leer('rechazados', []).concat(Object.assign({error: r.error}, p)));
        escribir('cola', cola().filter(x => x.op_id !== p.op_id)); cambio = true;
        toast('Un ingreso fue rechazado: ' + r.error, 'bad'); continue;
      }
      break;
    }
  } finally { enviando = false; }
  if (cambio && S.modulo === 'ing' && S.finca) { pintarMovimientos().then(pintarCoche); }
}
setInterval(enviarCola, 45000);
addEventListener('online', enviarCola);

/* ---------- Utilidades de pantalla ---------- */
function toast(msg, cls = '') {
  const d = document.createElement('div'); d.className = 'tst ' + cls; d.textContent = msg;
  $('#toast').appendChild(d); setTimeout(() => d.remove(), 3500);
}
const LOGO = `<svg viewBox="0 0 32 32" fill="none" stroke="#fff" stroke-width="1.6"><circle cx="16" cy="16" r="3"/><path d="M16 13c-2-5 0-9 0-9s2 4 0 9M19 16c5-2 9 0 9 0s-4 2-9 0M16 19c2 5 0 9 0 9s-2-4 0-9M13 16c-5 2-9 0-9 0s4-2 9 0M18 14c3-4 7-5 7-5s-1 4-5 7M18 18c4 3 5 7 5 7s-4-1-7-5M14 18c-3 4-7 5-7 5s1-4 5-7M14 14c-4-3-5-7-5-7s4 1 7 5"/></svg>`;
function cabecera() {
  const sub = !S.finca ? 'Cuarto frío' : 'Flor Sobrante · ' + {ing: 'ingreso (Bandas)', ctl: 'comprobación (Flor Control)', cf: 'recepción y egreso'}[S.modulo] + ' · ' + esc(S.finca);
  $('#hdr').innerHTML = `<div>${S.modulo ? '<button class="volver" data-a="volver">‹ Volver</button>' : ''}<div class="logo"><b>${LOGO}Florsani</b><small>FLORÍCOLA SAN ISIDRO LABRADOR</small></div><div class="sub">${sub}</div></div>
    <div class="usuario">${S.finca ? `👤 ${esc(S.nombre)}<br><button data-a="inicio">Salir</button><br>` : ''}${DEMO ? '<span class="red off">PRUEBA</span>' : ''}</div>`;
}
const chips = (nombre, lista, actual) => `<div class="chips">${lista.map(v => `<button type="button" class="chip ${String(v) === String(actual) ? 'sel' : ''}" data-a="chip" data-n="${nombre}" data-v="${esc(v)}">${esc(v)}</button>`).join('')}</div>`;
const opciones = (lista, actual, vacio) => `<option value="">${vacio}</option>` + lista.map(v => `<option ${String(v) === String(actual) ? 'selected' : ''}>${esc(v)}</option>`).join('');
const pestanas = lista => `<div class="tabs">${lista.map(([k, t]) => `<button class="${S.tab === k ? 'sel' : ''}" data-a="tab" data-v="${k}">${t}</button>`).join('')}</div>`;

/* ---------- Elegir de una lista, con opción de escribir otro ---------- */
let Q = {};   // texto buscado en cada lista
const NUM_RAMOS = Array.from({length: 50}, (_, i) => String(i + 1));         // 1 a 50
const NUM_TALLOS = Array.from({length: 20}, (_, i) => String((i + 1) * 5));    // tallos por ramo: 5 a 100
const NUM_LARGOS = [...new Set(CATALOGOS.longitudes.concat(Array.from({length: 11}, (_, i) => String(85 + i))))].sort((a, b) => a - b);   // los de la finca + del 85 al 95
const NUMERICOS = ['ramos', 'tallos', 'largo'];   // en estos, lo escrito se guarda aunque no esté en la lista
const listaDe = campo => ({tinte: CATALOGOS.tintes, gramaje: CATALOGOS.gramajes, empaque: CATALOGOS.empaques, cliente_pedido: leer('clientes', []),
  banda_origen: CONFIG.BANDAS, banda_destino: CONFIG.BANDAS, variedad: CATALOGOS.variedades, motivo: MOTIVOS, ramos: NUM_RAMOS, tallos: NUM_TALLOS, largo: NUM_LARGOS})[campo];
/* Casilla con lista que se abre debajo: se escribe y se toca la opción (clientes y tintes). */
const combo = (obj, campo, ayuda) => `<div class="cmb"><input data-combo="${campo}" placeholder="${ayuda}" value="${esc(obj[campo])}" autocomplete="off" ${NUMERICOS.includes(campo) ? 'inputmode="numeric"' : ''}><button type="button" class="desp" data-a="desplegar" data-n="${campo}" aria-label="Ver opciones">▼</button></div>
  <div class="opciones oculto" id="op_${campo}"></div>`;
const objActual = () => S.modulo === 'cf' ? E : F;
function abrirOpciones(campo, texto) {
  const caja = $('#op_' + campo); if (!caja) return;
  const q = texto.trim(), todos = listaDe(campo), l = filtrar(todos, q);
  const otro = q && !todos.some(v => v.toLowerCase() === q.toLowerCase())
    ? `<button type="button" class="nuevo" data-a="combo" data-n="${campo}" data-v="${esc(q)}">➕ Usar «${esc(q)}»</button>` : '';
  caja.innerHTML = l.map(v => `<button type="button" data-a="combo" data-n="${campo}" data-v="${esc(v)}">${esc(v)}</button>`).join('') + otro
    || '<p class="pequeno" style="padding:10px">No hay opciones cargadas. Escriba el nombre.</p>';
  caja.classList.remove('oculto'); caja.scrollTop = 0;
  marcarDesp(campo);
}
const marcarDesp = campo => document.querySelector(`[data-a="desplegar"][data-n="${campo}"]`)?.classList.toggle('abierto', !$('#op_' + campo)?.classList.contains('oculto'));
function cerrarOpciones(salvo) {
  document.querySelectorAll('.opciones:not(.oculto)').forEach(c => { if (c.id !== 'op_' + salvo) { c.classList.add('oculto'); marcarDesp(c.id.slice(3)); } });
}
function elegir(campo, valor) {
  objActual()[campo] = valor;
  const e = document.querySelector(`[data-combo="${campo}"]`);
  if (e) { e.value = valor; e.blur(); }
  $('#op_' + campo)?.classList.add('oculto'); marcarDesp(campo);
  if ($('#jd')) $('#jd').innerHTML = lineaJD();
  if ($('#tot_prod')) $('#tot_prod').innerHTML = lineaTotal();
  revisarBoton();
}
/* al tocar una opción la casilla no debe perder el foco antes de tiempo */
document.addEventListener('mousedown', ev => { if (ev.target.closest('.opciones, .desp')) ev.preventDefault(); });
document.addEventListener('click', ev => { if (!ev.target.closest('.cmb, .opciones')) cerrarOpciones(); });
document.addEventListener('focusin', ev => {
  const campo = ev.target.dataset?.combo; if (!campo) return;
  ev.target.select();   // la lista ya no se abre sola: solo con el botón ▼ o al escribir
  cerrarOpciones(campo);
});
document.addEventListener('focusout', ev => {
  const campo = ev.target.dataset?.combo; if (!campo || !objActual()) return;
  const q = ev.target.value.trim(), exacto = listaDe(campo).find(v => v.toLowerCase() === q.toLowerCase());
  if (!q) objActual()[campo] = '';              // se borró la casilla
  else if (NUMERICOS.includes(campo)) objActual()[campo] = q.replace(/\D/g, '').replace(/^0+/, '');
  else if (exacto) objActual()[campo] = exacto;
  ev.target.value = objActual()[campo] || '';    // lo escrito y no elegido no se guarda
  $('#op_' + campo)?.classList.add('oculto'); marcarDesp(campo);
  if ($('#jd')) $('#jd').innerHTML = lineaJD();
  if ($('#tot_prod')) $('#tot_prod').innerHTML = lineaTotal();
  revisarBoton();
});

/* Botones fijos más «Otro», que abre una casilla para escribir */
const conOtro = (obj, campo, lista) => {
  const libre = obj.libre && obj.libre[campo];
  return `<div class="chips">${lista.map(v => `<button type="button" class="chip ${!libre && obj[campo] === v ? 'sel' : ''}" data-a="chip" data-n="${campo}" data-v="${esc(v)}">${esc(v)}</button>`).join('')}
    <button type="button" class="chip ${libre ? 'sel' : ''}" data-a="otro" data-n="${campo}">Otro</button></div>
    ${libre ? `<input data-libre="${campo}" placeholder="Escriba cuál" value="${esc(obj[campo])}" style="margin-top:8px">` : ''}`;
};
async function cargarClientes() {
  const r = await api(conSesion({accion: 'clientes'}));
  if (r.ok && r.clientes.length) escribir('clientes', r.clientes);
}

/* ---------- Pantallas ---------- */
function render() {
  CARGA++;
  cabecera();
  if (S.finca) return {ing: vIngreso, ctl: vControl, cf: vCuartoFrio}[S.modulo]();
  const opcion = (m, t, r) => `<button type="button" class="opcion ${S.modulo === m ? 'sel' : ''}" data-a="modulo" data-v="${m}"><b>${t}</b><span>Responsable: ${r}</span></button>`;
  $('#app').innerHTML = `<form class="card" id="fentrada"><h3>¿Qué va a registrar?</h3>
    ${opcion('cajas', '📦 Cajas sin pistolear', 'Cuarto frío')}${opcion('ing', '🎨 Flor Sobrante · Bandas (ingreso)', 'Bandas · registra el sobrante')}${opcion('ctl', '🔎 Flor Sobrante · Comprobación', 'Flor Control · comprueba lo que registró Bandas')}${opcion('cf', '🔒 Flor Sobrante · Recepción y egreso', 'Cuarto frío · acepta lo comprobado y saca')}
    ${S.modulo ? `<label class="t">Finca</label>${chips('finca', CATALOGOS.fincas, S.fincaSel)}
      <label class="t">Su nombre</label><input id="nombre" value="${esc(S.nombre)}" placeholder="Escriba su nombre y apellido" autocomplete="name">
      ${S.modulo === 'cf' || S.modulo === 'ctl' ? `<label class="t">${S.modulo === 'ctl' ? 'Clave de Flor Control' : 'Clave para sacar sobrante'}</label><input id="pin" type="password" inputmode="numeric" autocomplete="off">
      ${DEMO ? `<p class="ayuda">Modo de prueba: ${CLAVES_PRUEBA[rolActual()]}</p>` : ''}` : ''}
      <div class="err" id="err"></div><button class="btn" type="submit">Entrar</button>` : ''}</form>
    ${instalador ? '<button class="btn sec" data-a="instalar">📲 Instalar la app en este equipo</button>' : ''}`;
}

/* ----- Ingreso ----- */
const formNuevo = () => ({coche: '', variedad: CONFIG.VARIEDAD_DEFECTO, largo: CONFIG.LARGO_DEFECTO, tinte: '', gramaje: '', empaque: '', cliente_pedido: '', libre: {}, ramos: '', banda_origen: '', tallos: '', obs: '', lleno: {}, sel: {}});
/* El coche que se está llenando se guarda en el celular: no se pierde si se cierra la app. */
const borrador = () => Object.assign(formNuevo(), leer('borrador_' + S.finca, {}));
const guardarBorrador = () => { if (F && S.finca && S.modulo === 'ing') escribir('borrador_' + S.finca, F); };
/* Datos de flor que se copian en cada procona tocada */
const CAMPOS_FLOR = ['variedad', 'largo', 'tinte', 'gramaje', 'empaque', 'cliente_pedido', 'ramos', 'tallos', 'banda_origen', 'obs'];
const filtrar = (lista, q) => { q = q.trim().toLowerCase(); return q ? lista.filter(t => t.toLowerCase().includes(q)) : lista; };
const faltaFlor = () => [['variedad', 'variedad'], ['largo', 'largo'], ['tinte', 'tinte'], ['ramos', 'ramos por procona'], ['tallos', 'tallos por ramo'], ['banda_origen', 'banda de origen']]
  .filter(([k]) => !String(F[k]).trim() || ((k === 'tallos' || k === 'ramos') && !(Number(F[k]) > 0))).map(([, t]) => t);
/* Cada procona lleva R ramos y cada ramo T tallos: tallos de la procona = R × T */
const lineaTotal = () => { const r = Number(F.ramos), t = Number(F.tallos);
  return r > 0 && t > 0 ? `Cada procona: <b>${rm(r)} × ${fi(t)} tallos = ${fi(r * t)} tallos</b>` : 'Elija los ramos de cada procona y los tallos de cada ramo'; };
const llenas = () => Object.keys(F.lleno);
const totales = () => llenas().reduce((a, n) => { const l = F.lleno[n]; a.ramos += Number(l.ramos) || 0; a.tallos += Number(l.tallos); return a; }, {ramos: 0, tallos: 0});
const textoTotal = () => { const t = totales(); return `${t.ramos ? rm(t.ramos) + ' · ' : ''}${fi(t.tallos)} tallos`; };
const pisoDe = n => Number(n) >= 10 ? 'Superior' : 'Inferior';

const lineaJD = () => `JD ${Logica.juliano(ymd(new Date()))} · ${new Date().getFullYear()} · ${esc(F.variedad || 'sin variedad')} · ${esc(F.largo || '—')} cm`;
/* Coche con dos pisos: abajo proconas 1 a 9, arriba 10 a 18. Se pintan las que ya tienen flor y la elegida. */
const PISOS = [['Superior', 10], ['Inferior', 1]];
function ocupadas() {
  const o = {}, coche = String(F.coche).trim();
  if (!coche) return o;
  const sumar = x => { if (String(x.coche) === coche && x.procona) o[x.procona] = (o[x.procona] || 0) + Number(x.tallos); };
  (CACHE.inventario || []).forEach(sumar);                                          // aceptadas
  (CACHE.hoy || []).filter(m => m.tipo === 'INGRESO' && (m.estado === 'PENDIENTE' || m.estado === 'COMPROBADO')).forEach(sumar);   // por comprobar o por aceptar
  cola().filter(p => p.finca === S.finca).forEach(sumar);                            // sin enviar
  return o;
}
const elegidas = () => Object.keys(F.sel || {}).sort((a, b) => a - b);
function dibujoCoche() {
  const o = ocupadas(), k = elegidas().length;
  const piso = ([nombre, desde]) => `<p class="pequeno">Piso ${nombre.toLowerCase()} (${desde} a ${desde + 8})</p>
    <div class="piso">${Array.from({length: 9}, (_, i) => desde + i).map(n => { const l = F.lleno[n];
      return `<button type="button" class="pro ${o[n] ? 'llena' : ''} ${l ? 'sel' : ''} ${F.sel[n] ? 'eleg' : ''}" data-a="procona" data-v="${n}"><b>${n}</b><small>${l ? fi(l.tallos) : o[n] ? fi(o[n]) : F.sel[n] ? '✔' : ''}</small></button>`; }).join('')}</div>`;
  return `<label class="t" style="margin-top:0">1 · Toque las proconas que llevan el mismo producto</label>
    <p class="pequeno">Elija una o varias. Luego llene los datos de abajo y toque «Agregar». Para otro producto, repita.</p>
    <div class="coche">${PISOS.map(piso).join('')}</div>
    <p class="pequeno"><span class="muestra eleg"></span> elegida &nbsp; <span class="muestra sel"></span> ya agregada &nbsp; <span class="muestra llena"></span> ya tiene flor</p>
    <div class="fila"><button type="button" class="btn sec" data-a="elegirLibres">Elegir todas las libres</button>${k ? '<button type="button" class="btn sec" data-a="limpiarSel">Quitar elección</button>' : ''}</div>`;
}
function dibujoAgregar() {
  const ks = elegidas(), grupo = {};
  llenas().forEach(n => { const l = F.lleno[n], c = l.tinte + '|' + l.ramos + '|' + l.tallos; (grupo[c] = grupo[c] || []).push(n); });
  const resumen = Object.entries(grupo).map(([c, ns]) => { const l = F.lleno[ns[0]];
    return `<li><span class="info"><b>${esc(l.tinte)}</b> · ${esc(l.variedad)}<br><span class="s">proconas ${ns.sort((a, b) => a - b).join(', ')} · ${Number(l.ramos) ? `${rm(l.ramos)} × ${fi(l.tpr || Math.round(l.tallos / l.ramos))} tallos c/u` : `${fi(l.tallos)} tallos c/u`}</span></span><span class="tag ok">${Number(l.ramos) ? rm(ns.length * Number(l.ramos)) + ' · ' : ''}${fi(ns.length * Number(l.tallos))} tallos</span></li>`; }).join('');
  return `<button type="button" class="btn" data-a="agregar" ${ks.length ? '' : 'disabled'}>${ks.length ? `2 · Agregar ${ks.length === 1 ? 'la procona' : 'las proconas'} ${ks.join(', ')} al coche` : '2 · Elija proconas arriba para agregarlas'}</button>
    ${resumen ? `<div class="card" style="margin-top:12px"><label class="t" style="margin-top:0">Ya agregado al coche</label><ul class="lista">${resumen}</ul><p class="pequeno" style="margin-top:8px"><b>Total del coche: ${textoTotal()}</b></p><button type="button" class="btn sec" data-a="vaciar">Quitar todo lo agregado</button></div>` : ''}`;
}
const pintarCoche = () => { const e = $('#coche_dib'); if (e && F) { e.innerHTML = dibujoCoche(); const g = $('#agregar_dib'); if (g) g.innerHTML = dibujoAgregar(); revisarBoton(); } };
async function traerOcupadas() {
  const mia = CARGA, r = await api(conSesion({accion: 'inventario'}));
  if (r.ok) CACHE.inventario = r.inventario;
  if (mia === CARGA) pintarCoche();
}

function vIngreso() {
  S.tab = S.tab || 'ingreso';
  F = F || borrador();
  const h = pestanas([['ingreso', '⬇ Ingreso'], ['inventario', '📋 Inventario']]);
  if (S.tab === 'inventario') {
    $('#app').innerHTML = h + '<div class="card" id="tabla"></div>';
    return pintarInventario();
  }
  $('#app').innerHTML = h + `<form id="fingreso">
    <div class="card"><label class="t" style="margin-top:0">Nº de coche</label><input data-f="coche" inputmode="numeric" placeholder="Ej. 12" value="${esc(F.coche)}"></div>
    <div class="card" id="coche_dib">${dibujoCoche()}</div>
    <p class="paso2">Datos del producto de las proconas elegidas</p>
    <div class="card"><label class="t" style="margin-top:0">Variedad de Gypsophila</label>${combo(F, 'variedad', 'Elija la variedad')}
      <label class="t">Largo (cm)</label>${combo(F, 'largo', 'Elija o escriba el largo')}
      <div class="jd" id="jd">${lineaJD()}</div>
      <p class="pequeno">El JD se asigna automáticamente al registrar.</p></div>
    <div class="card"><label class="t" style="margin-top:0">Cliente del que sobró (opcional)</label>${combo(F, 'cliente_pedido', '🔍 Escriba el cliente')}</div>
    <div class="card"><label class="t" style="margin-top:0">Tinte</label>${combo(F, 'tinte', '🔍 Escriba el tinte')}
      <label class="t">Gramaje (opcional)</label>${combo(F, 'gramaje', 'Escriba o elija el gramaje')}
      <label class="t">Empaque (opcional)</label>${combo(F, 'empaque', 'Escriba o elija el empaque')}
      <label class="t">Banda de origen</label>${combo(F, 'banda_origen', 'Escriba o elija la banda')}
      <label class="t">Ramos en cada procona</label>${combo(F, 'ramos', 'Elija o escriba los ramos')}
      <label class="t">Tallos en cada ramo</label>${combo(F, 'tallos', 'Elija o escriba los tallos de un ramo')}
      <p class="pequeno" id="tot_prod" style="background:#eef5f0;border-radius:10px;padding:10px;margin-top:10px">${lineaTotal()}</p>
      <label class="t">Observaciones (opcional)</label><input data-f="obs" placeholder="Ej. pedido 4521 cancelado" value="${esc(F.obs)}"></div>
    <div id="agregar_dib">${dibujoAgregar()}</div>
    <p class="paso2">3 · Cuando termine, suba el coche</p>
    <button class="btn" type="submit" id="enviar"></button></form>
    <div class="card" style="margin-top:14px"><h3>Movimientos de hoy</h3><div id="movs">Cargando…</div></div>`;
  revisarBoton();
  pintarMovimientos().then(pintarCoche);
  traerOcupadas();
}
function revisarBoton() {
  const b = $('#enviar'); if (!b || !$('#fingreso')) return;
  const k = llenas().length;
  const conFlor = new Set(llenas().concat(Object.keys(ocupadas()))).size;
  b.textContent = !k ? 'Aún no hay proconas agregadas al coche'
    : conFlor >= 18 ? `Subir coche completo · ${textoTotal()}`
    : `Subir semi lleno · ${k} ${k === 1 ? 'procona' : 'proconas'} · ${textoTotal()}`;
  b.disabled = !k || !String(F.coche).trim();
  guardarBorrador();
}
/* Pasa los datos de arriba a las proconas elegidas y deja el formulario listo para otro producto */
function agregarElegidas() {
  const ns = elegidas();
  if (!ns.length) return toast('Elija primero las proconas', 'warn');
  if (!String(F.coche).trim()) return toast('Escriba primero el número de coche', 'warn');
  const falta = faltaFlor();
  if (falta.length) return toast('Falta: ' + falta.join(', '), 'warn');
  const R = Number(F.ramos), T = Number(F.tallos);
  ns.forEach(n => { F.lleno[n] = Object.assign(Object.fromEntries(CAMPOS_FLOR.map(c => [c, F[c]])), {ramos: R, tpr: T, tallos: R * T}); });
  F.sel = {};
  Object.assign(F, {tinte: '', gramaje: '', empaque: '', ramos: '', tallos: '', obs: ''});   // el siguiente producto parte limpio
  toast(`Agregadas ${ns.length} ${ns.length === 1 ? 'procona' : 'proconas'}: ${rm(ns.length * R)} · ${fi(ns.length * R * T)} tallos`, 'ok');
  guardarBorrador(); redibujarIngreso();
  $('#coche_dib')?.scrollIntoView({block: 'start'});
}
function redibujarIngreso() {
  const y = scrollY, pos = [...document.querySelectorAll('.caja')].map(c => c.scrollTop);
  CARGA++; vIngreso();
  document.querySelectorAll('.caja').forEach((c, i) => { c.scrollTop = pos[i] || 0; });
  scrollTo(0, y);
}

function listaMovimientos(movs, pendientes) {
  const filas = pendientes.map(p => `<li><span class="info"><b>${p.ramos ? rm(p.ramos) + ' · ' : ''}${fi(p.tallos)} tallos</b> · coche ${esc(p.coche)}${p.procona ? ' · P' + esc(p.procona) : ''} · ${esc(p.tinte)}</span><span class="tag">Sin enviar</span></li>`)
    .concat(movs.map(m => `<li><span class="info"><b>${m.tipo === 'EGRESO' ? '−' : '+'}${m.ramos ? rm(m.ramos) + ' · ' : ''}${fi(m.tallos)} tallos</b> · coche ${esc(m.coche)}${m.procona ? ' · P' + esc(m.procona) : ''} · ${esc(m.tinte)}<br><span class="s">${esc(String(m.ts_servidor).slice(11, 16))} · ${esc(m.responsable)}${m.destino ? ' · ' + esc(m.destino) : ''}${m.cliente_pedido ? ' · ' + esc(m.cliente_pedido) : ''}${m.estado === 'RECHAZADO' ? ' · ' + esc(m.obs) : ''}</span></span>
      ${S.modulo === 'cf' && m.tipo === 'EGRESO' && m.estado !== 'ANULADO' ? `<button class="btn sec peq" data-a="anularEgreso" data-v="${esc(m.op_id)}">Anular</button>` : ''}
      <span class="tag ${m.estado === 'ACEPTADO' ? 'ok' : ''}">${esc(m.tipo === 'EGRESO' && m.estado !== 'ANULADO' ? 'Egreso' : m.estado)}</span></li>`));
  return filas.length ? `<ul class="lista">${filas.join('')}</ul>` : '<div class="empty">Sin movimientos hoy</div>';
}
async function pintarMovimientos() {
  const mia = CARGA, el = () => $('#movs');
  const pend = () => cola().filter(p => p.finca === S.finca);
  if (el()) el().innerHTML = listaMovimientos(CACHE.hoy || [], pend());
  const r = await api(conSesion({accion: 'hoy'}));
  if (mia !== CARGA || !el()) return;
  if (r.ok) CACHE.hoy = r.movimientos;
  el().innerHTML = (r.ok ? '' : `<div class="aviso warn">${esc(r.error)}. Se muestra lo último leído.</div>`) + listaMovimientos(CACHE.hoy || [], pend());
}

const posicion = x => esc([x.piso, x.procona ? 'P' + x.procona : ''].filter(Boolean).join(' · '));
function tablaInventario(inv, filtro) {
  const q = (filtro || '').toLowerCase();
  const l = inv.filter(x => !q || `${x.coche} ${x.tinte} ${x.variedad} ${x.gramaje}`.toLowerCase().includes(q));
  if (!l.length) return '<div class="empty">No hay flor en el inventario</div>';
  const t = k => l.reduce((s, x) => s + x[k], 0);
  return `<div class="kpis"><div class="kpi"><small>Tallos</small><b>${fi(t('tallos'))}</b></div><div class="kpi warn"><small>Por vencer (2 días)</small><b>${fi(t('porVencer'))}</b></div><div class="kpi bad"><small>Vencidos (3+)</small><b>${fi(t('vencidos'))}</b></div></div>
    <div class="tw"><table><thead><tr><th>Coche</th><th>Tinte</th><th>Gramaje</th><th class="n">Tallos</th><th class="n">Días</th></tr></thead><tbody>
    ${l.map(x => `<tr><td>${esc(x.coche)}<br><span class="pequeno">${posicion(x)}</span></td><td>${esc(x.tinte)}<br><span class="pequeno">${esc(x.variedad)} · ${esc(x.largo)}</span></td><td>${esc(x.gramaje) || '—'}</td><td class="n">${x.ramos ? rm(x.ramos) + '<br>' : ''}${fi(x.tallos)}</td><td class="n"><span class="tag ${x.dias >= 3 ? '' : 'ok'}">${x.dias}</span></td></tr>`).join('')}
    <tr class="tot"><td colspan="3">Total</td><td class="n">${fi(t('tallos'))}</td><td></td></tr></tbody></table></div>`;
}
async function traer(accion, campo) {
  const r = await api(conSesion({accion}));
  if (r.ok) { CACHE[accion] = r[campo]; CACHE[accion + 'Hora'] = new Date().toTimeString().slice(0, 5); }
  return r;
}
const avisoCopia = (r, accion) => r.ok ? '' : `<div class="aviso ${r.codigo === 'PIN' ? 'err' : 'warn'}">${esc(r.error)}${r.codigo !== 'PIN' && CACHE[accion] ? '. Copia de las ' + CACHE[accion + 'Hora'] : ''}</div>`;

async function pintarInventario() {
  const mia = CARGA, el = $('#tabla'); if (!el) return;
  el.innerHTML = '<div class="empty">Cargando…</div>';
  const r = await traer('inventario', 'inventario');
  if (mia !== CARGA) return;
  el.innerHTML = avisoCopia(r, 'inventario') + (CACHE.inventario ? `<input id="filtro" placeholder="Filtrar por coche, tinte o gramaje" style="margin-bottom:10px"><div id="cuerpo">${tablaInventario(CACHE.inventario)}</div>` : '');
}

function verInventarioOHoy() {
  if (S.tab === 'inventario') { $('#cont').innerHTML = '<div class="card" id="tabla"></div>'; pintarInventario(); }
  else { $('#cont').innerHTML = '<div class="card"><div id="movs">Cargando…</div></div>'; pintarMovimientos(); }
}
/* ----- Cuarto frío ----- */
function vCuartoFrio() {
  S.tab = S.tab || 'aceptar';
  $('#app').innerHTML = `${pestanas([['aceptar', 'Por aceptar'], ['egreso', 'Egreso'], ['inventario', 'Inventario'], ['hoy', 'Hoy']])}<div id="cont"></div>`;
  if (S.tab === 'aceptar') pintarPorRevisar();
  else if (S.tab === 'egreso') pintarEgreso();
  else verInventarioOHoy();
}
/* Flor Control («Por comprobar») y cuarto frío («Por aceptar») usan la misma pantalla con textos y acciones distintos. */
const PASO = () => S.modulo === 'ctl'
  ? {lista: 'porComprobar', ok: 'comprobar', coche: 'comprobarCoche', btn: 'Comprobar', todo: 'Comprobar todo el coche', ando: 'Comprobando', hecho: 'Comprobado', ya: 'comprobar', vacio: 'No hay ingresos por comprobar'}
  : {lista: 'porAceptar', ok: 'aceptar', coche: 'aceptarCoche', btn: 'Aceptar', todo: 'Aceptar todo el coche', ando: 'Aceptando', hecho: 'Aceptado', ya: 'aceptar', vacio: 'No hay ingresos por aceptar (los trae Flor Control ya comprobados)'};
const enPorRevisar = () => (S.modulo === 'cf' || S.modulo === 'ctl') && S.tab === 'aceptar';
function vControl() {
  S.tab = S.tab || 'aceptar';
  $('#app').innerHTML = `${pestanas([['aceptar', 'Por comprobar'], ['inventario', 'Inventario'], ['hoy', 'Hoy']])}<div id="cont"></div>`;
  if (S.tab === 'aceptar') pintarPorRevisar(); else verInventarioOHoy();
}
async function pintarPorRevisar() {
  const mia = CARGA, P = PASO();
  $('#cont').innerHTML = '<div class="empty">Cargando…</div>';
  const r = await traer(P.lista, 'lotes');
  if (mia !== CARGA) return;
  const l = r.ok ? r.lotes : [];
  const tarjeta = x => `<div class="card">
    <h3>Coche ${esc(x.coche)} ${posicion(x)} · ${esc(x.tinte)} · ${x.ramos ? rm(x.ramos) + ' · ' : ''}${fi(x.tallos)} tallos</h3>
    <p class="pequeno">${x.cliente_pedido ? 'Cliente: ' + esc(x.cliente_pedido) + '<br>' : ''}${esc(x.variedad)} ${esc(x.largo)} cm · gramaje ${esc(x.gramaje) || '—'} · ${esc(x.empaque) || 'sin empaque'}${x.ramos ? ' · ' + fi(Math.round(x.tallos / x.ramos)) + ' tallos por ramo' : ''}<br>Banda ${esc(x.banda_origen)} · ${x.motivo && x.motivo !== 'Sobrante' ? esc(x.motivo) + ' · ' : ''}${esc(x.responsable)} · ${esc(String(x.ts_servidor).slice(0, 16))}${x.obs ? '<br>' + esc(x.obs) : ''}</p>
    ${x.comprobado_por ? `<p class="pequeno">✔ Comprobado por ${esc(x.comprobado_por)} · ${esc(String(x.comprobado_ts).slice(0, 16))}</p>` : ''}
    <div class="fila"><button class="btn" data-a="${P.ok}" data-v="${esc(x.id)}" data-info="${x.ramos ? rm(x.ramos) + ' · ' : ''}${fi(x.tallos)} tallos">${P.btn}</button><button class="btn sec" data-a="pedirRechazo">Rechazar</button></div>
    <div class="oculto rechazo"><label class="t">¿Por qué se rechaza?</label><input placeholder="Ej. conteo no coincide">
      <button class="btn" data-a="rechazar" data-v="${esc(x.id)}">Confirmar rechazo</button></div></div>`;
  const coches = {};
  l.forEach(x => (coches[x.coche] = coches[x.coche] || []).push(x));
  const bloque = ([coche, lotes]) => {
    lotes.sort((a, b) => Number(a.procona) - Number(b.procona));
    const total = lotes.reduce((s, x) => s + Number(x.tallos), 0), ramosT = lotes.reduce((s, x) => s + (Number(x.ramos) || 0), 0);
    return (lotes.length > 1 ? `<div class="card"><h3>Coche ${esc(coche)} · ${lotes.length} por ${P.ya} · ${ramosT ? rm(ramosT) + ' · ' : ''}${fi(total)} tallos</h3>
      <button class="btn" data-a="${P.coche}" data-v="${esc(coche)}">${P.todo} ${esc(coche)}</button></div>` : '') + lotes.map(tarjeta).join('');
  };
  $('#cont').innerHTML = avisoCopia(r, P.lista) + (l.length ? Object.entries(coches).map(bloque).join('')
    : (r.ok ? `<div class="empty">${P.vacio}</div>` : '')) + (r.ok ? '<button class="btn sec" data-a="refrescar">Actualizar</button>' : '');
}

/* Un egreso sin confirmación se guarda con su op_id y se reenvía igual: así nunca descuenta dos veces. */
const egresoPendiente = () => leer('egreso_pendiente', null);

async function pintarEgreso() {
  const mia = CARGA;
  const p = egresoPendiente();
  if (p) {
    $('#cont').innerHTML = `<div class="aviso warn"><b>Hay un egreso sin confirmar</b><br>${p.items.map(i => `${fi(i.tallos)} ${esc(i.tinte)} (coche ${esc(i.coche)})`).join(', ')} → ${esc(p.destino)}</div>
      <button class="btn" data-a="reintentar">Reintentar</button>`;
    return;
  }
  $('#cont').innerHTML = '<div class="empty">Cargando…</div>';
  const r = await traer('inventario', 'inventario');
  if (mia !== CARGA) return;
  if (!r.ok) { $('#cont').innerHTML = `<div class="aviso warn">${esc(r.error)}. Para egresar se necesita conexión.</div><button class="btn sec" data-a="refrescar">Reintentar</button>`; return; }
  E = E || {coche: '', cant: {}, banda_destino: '', destino: '', cliente_pedido: '', obs: '', libre: {}};
  dibujarEgreso();
}
/* Si el inventario trae ramos (tpr = tallos por ramo) se saca en ramos; si no (datos viejos), en tallos. */
const enRamos = g => Number(g.tpr) > 0 && Number(g.ramos) > 0;
const hayDe = g => enRamos(g) ? g.ramos : g.tallos;
const aTallos = (g, c) => { c = Number(c) || 0; return enRamos(g) ? (c >= g.ramos ? g.tallos : Math.min(g.tallos, c * g.tpr)) : c; };
const quedan = (c, g) => { c = Number(c) || 0; const hay = hayDe(g), r = enRamos(g), u = n => r ? rm(n) : fi(n) + (n === 1 ? ' tallo' : ' tallos');
  return c > hay ? 'No alcanza: solo hay ' + u(hay) : c > 0 ? `Sale ${u(c)}${r ? ' (' + fi(aTallos(g, c)) + ' tallos)' : ''} · queda${hay - c === 1 ? '' : 'n'} ${hay - c}` : 'No sale nada de esta procona'; };
const pasoDe = g => enRamos(g) ? 1 : g.tallos >= 100 ? 10 : g.tallos >= 20 ? 5 : 1;
const colorQuedan = t => t.startsWith('No alcanza') ? '' : 'style="color:#4a5a52"';
function poner(i, n, quien) {
  E.cant[i] = n ? String(n) : '';
  const t = quedan(E.cant[i], grupos()[i]);
  document.querySelectorAll(`[data-cant="${i}"]`).forEach(x => { if (x !== quien) x.value = E.cant[i] || (x.type === 'range' ? 0 : ''); });
  const m = document.querySelector(`[data-stock="${i}"]`);
  m.textContent = t; m.style.color = t.startsWith('No alcanza') ? '' : '#4a5a52';
  m.closest('.proc').classList.toggle('sale', n > 0);
}
const grupos = () => (CACHE.inventario || []).filter(x => String(x.coche) === String(E.coche)).sort((a, b) => b.dias - a.dias);   // lo más antiguo primero
function dibujarEgreso() {
  const coches = [...new Set((CACHE.inventario || []).map(x => String(x.coche)))];
  if (!coches.length) { $('#cont').innerHTML = '<div class="empty">No hay flor aceptada para egresar</div>'; return; }
  $('#cont').innerHTML = `<form class="card" id="fegreso"><label class="t">¿De qué coche sale?</label>${chips('coche_eg', coches, E.coche)}
    ${E.coche ? grupos().map((g, i) => `<div class="proc">
      <div class="ptit"><b>${g.procona ? 'Procona ' + esc(g.procona) : 'Coche ' + esc(g.coche)}</b><span class="pequeno">${esc(g.piso)}</span></div>
      <p class="pequeno" style="margin:2px 0 8px"><b>${esc(g.tinte)}</b> · ${esc(g.variedad)} · ${g.dias} ${g.dias === 1 ? 'día' : 'días'}</p>
      <p class="hay">En esta procona hay <b>${enRamos(g) ? rm(hayDe(g)) : fi(hayDe(g)) + ' tallos'}</b></p>
      <label class="t" style="margin-top:8px">${enRamos(g) ? 'Ramos' : 'Tallos'} que salen de esta procona</label>
      <div class="paso"><button type="button" class="btn sec" data-a="paso" data-v="${i}" data-d="-${pasoDe(g)}">−</button><input data-cant="${i}" inputmode="numeric" placeholder="0" value="${E.cant[i] || ''}"><button type="button" class="btn sec" data-a="paso" data-v="${i}" data-d="${pasoDe(g)}">+</button></div>
      <div class="pie"><span class="err" data-stock="${i}" ${colorQuedan(quedan(E.cant[i], g))}>${quedan(E.cant[i], g)}</span><button type="button" class="btn sec peq" data-a="todo" data-v="${i}">Sacar todo</button></div></div>`).join('') : ''}
    <label class="t">Banda de destino</label>${combo(E, 'banda_destino', 'Escriba o elija la banda')}
    <label class="t">¿A dónde va?</label>${conOtro(E, 'destino', DESTINOS)}
    <label class="t">Cliente (opcional)</label>${combo(E, 'cliente_pedido', '🔍 Escriba el cliente')}
    <label class="t">Observaciones</label><input data-e="obs" value="${esc(E.obs)}">
    <div class="err" id="err"></div><button class="btn" type="submit" id="enviar">Registrar egreso</button></form>`;
}
async function mandarEgreso(p) {
  const r = await api(Object.assign({pin: S.pin}, p));
  if (r.ok) { escribir('egreso_pendiente', null); E = null; delete CACHE.inventario; toast('Egreso registrado', 'ok'); }
  else if (r.codigo === 'SIN_STOCK' || r.codigo === 'DATOS') { escribir('egreso_pendiente', null); toast(r.error, 'bad'); }
  else toast(r.error + '. Quedó pendiente de confirmar.', 'warn');
  if (S.modulo === 'cf' && S.tab === 'egreso') render();
}

/* ---------- Volver: botón de arriba y botón «atrás» del celular ---------- */
function volver() {
  Object.assign(S, {modulo: null, finca: null, fincaSel: null, pin: '', tab: null});
  F = E = null; Q = {}; CACHE = {}; render(); scrollTo(0, 0);
  return true;
}
let conHistorial = false;   // una sola entrada extra en el historial mientras se está dentro de un módulo
const marcarHistorial = () => { if (!conHistorial) { history.pushState({dentro: 1}, ''); conHistorial = true; } };
addEventListener('popstate', () => {
  conHistorial = false;
  if (S.modulo && !volver()) marcarHistorial();
});

/* ---------- Eventos ---------- */
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a, v = b.dataset.v, n = b.dataset.n;
  if (a === 'inicio') { Object.assign(S, {modulo: null, finca: null, fincaSel: null, pin: '', tab: null}); F = E = null; Q = {}; CACHE = {}; render(); }
  else if (a === 'volver') volver();
  else if (a === 'modulo') { if (v === 'cajas') { location.href = CONFIG.URL_CAJAS; return; } S.modulo = v; marcarHistorial(); render(); }
  else if (a === 'tab') { S.tab = v; render(); }
  else if (a === 'chip') {
    if (n === 'finca') { S.fincaSel = v; b.parentElement.querySelectorAll('.chip').forEach(x => x.classList.toggle('sel', x === b)); return; }
    if (n === 'coche_eg') { E.coche = v; E.cant = {}; dibujarEgreso(); return; }
    const obj = S.modulo === 'cf' ? E : F;
    obj[n] = (n === 'gramaje' || n === 'empaque' || n === 'cliente_pedido') && obj[n] === v ? '' : v;
    obj.libre[n] = false; Q[n] = '';
    S.modulo === 'cf' ? dibujarEgreso() : redibujarIngreso();
  }
  else if (a === 'otro') {
    const obj = S.modulo === 'cf' ? E : F;
    obj.libre[n] = true; obj[n] = '';
    S.modulo === 'cf' ? dibujarEgreso() : redibujarIngreso();
    $(`[data-libre="${n}"]`).focus();
  }
  else if (a === 'pedirRechazo') b.closest('.card').querySelector('.rechazo').classList.remove('oculto');
  else if (a === 'desplegar') {
    const caja = $('#op_' + n);
    if (caja.classList.contains('oculto')) { cerrarOpciones(n); abrirOpciones(n, ''); } else { caja.classList.add('oculto'); marcarDesp(n); }
  }
  else if (a === 'combo') elegir(n, v);
  else if (a === 'procona') {
    if (F.lleno[v]) { delete F.lleno[v]; pintarCoche(); }          // ya agregada: se quita
    else { if (F.sel[v]) delete F.sel[v]; else F.sel[v] = true; pintarCoche(); }
  }
  else if (a === 'elegirLibres') {
    const o = ocupadas();
    Array.from({length: 18}, (_, i) => String(i + 1)).filter(n => !F.lleno[n] && !o[n]).forEach(n => { F.sel[n] = true; });
    pintarCoche();
  }
  else if (a === 'limpiarSel') { F.sel = {}; pintarCoche(); }
  else if (a === 'agregar') agregarElegidas();
  else if (a === 'vaciar') { if (confirm('¿Quitar todo lo agregado al coche?')) { F.lleno = {}; pintarCoche(); } }
  else if (a === 'aceptarCoche' || a === 'comprobarCoche') {
    const P = PASO(), lotes = (CACHE[P.lista] || []).filter(x => String(x.coche) === v);
    if (!lotes.length || !confirm(`¿${P.btn} los ${lotes.length} ingresos del coche ${v}?`)) return;
    document.querySelectorAll('#cont button').forEach(x => { x.disabled = true; });
    let n = 0, error = '', rT = 0, tT = 0;
    for (const x of lotes) {
      b.textContent = `${P.ando} ${n + 1} de ${lotes.length}…`;
      const r = await api(conSesion({accion: P.ok, id: x.id}));
      if (!r.ok) { error = r.error; break; }
      n++; rT += Number(x.ramos) || 0; tT += Number(x.tallos);
    }
    toast(error ? `Van ${n} de ${lotes.length}. ${error}` : `Coche ${v}: ${P.hecho.toLowerCase()} ${rT ? rm(rT) + ' · ' : ''}${fi(tT)} tallos`, error ? 'bad' : 'ok');
    if (enPorRevisar()) render();
  }
  else if (a === 'paso') { const hay = hayDe(grupos()[v]); poner(v, Math.max(0, Math.min(hay, Number(E.cant[v] || 0) + Number(b.dataset.d)))); }
  else if (a === 'cero') poner(v, 0);
  else if (a === 'todo') poner(v, hayDe(grupos()[v]));
  else if (a === 'refrescar') render();
  else if (a === 'instalar' && instalador) instalador.prompt();
  else if (a === 'reintentar') { b.disabled = true; await mandarEgreso(egresoPendiente()); }
  else if (a === 'anularEgreso') {
    if (!confirm('¿Anular este egreso completo? La flor vuelve al inventario.')) return;
    b.disabled = true;
    const r = await api(conSesion({accion: a, op: v}));
    toast(r.ok ? 'Egreso anulado' : r.error, r.ok ? 'ok' : 'bad');
    delete CACHE.hoy; delete CACHE.inventario; E = null;
    if (S.modulo === 'cf' && S.tab === 'hoy') render();
  }
  else if (a === 'aceptar' || a === 'comprobar' || a === 'rechazar') {
    const extra = {accion: a, id: v};
    if (a === 'rechazar') {
      extra.motivo_rechazo = b.parentElement.querySelector('input').value.trim();
      if (!extra.motivo_rechazo) return toast('Escriba el motivo del rechazo', 'warn');
    }
    b.disabled = true;
    const r = await api(conSesion(extra));
    toast(r.ok ? (a === 'aceptar' ? 'Aceptado: ' + (b.dataset.info || '') : a === 'comprobar' ? 'Comprobado: ' + (b.dataset.info || '') : 'Rechazado') : r.error, r.ok ? 'ok' : 'bad');
    if (enPorRevisar()) render();
  }
});

document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.id === 'nombre') S.nombre = t.value;
  else if (t.dataset.combo) {
    if (NUMERICOS.includes(t.dataset.combo)) objActual()[t.dataset.combo] = t.value.replace(/\D/g, '').replace(/^0+/, '');
    if ($('#tot_prod')) $('#tot_prod').innerHTML = lineaTotal();
    abrirOpciones(t.dataset.combo, t.value);
  }
  else if (t.dataset.libre) { (S.modulo === 'cf' ? E : F)[t.dataset.libre] = t.value.trim(); revisarBoton(); }
  else if (t.id === 'filtro') $('#cuerpo').innerHTML = tablaInventario(CACHE.inventario, t.value);
  else if (t.dataset.f) {
    F[t.dataset.f] = t.value;
    if (t.dataset.f === 'coche') pintarCoche();
    if ($('#jd')) $('#jd').innerHTML = lineaJD();
    revisarBoton();
  }
  else if (t.dataset.e) E[t.dataset.e] = t.value;
  else if (t.dataset.cant != null) {
    poner(t.dataset.cant, Number(t.value.replace(/\D/g, '')), t);
  }
});

document.addEventListener('submit', async ev => {
  ev.preventDefault();
  const err = m => { $('#err').textContent = m; };
  if (ev.target.id === 'fentrada') {
    S.nombre = $('#nombre').value.trim();
    if (!S.fincaSel) return err('Elige la finca');
    if (!S.nombre) return err('Escribe tu nombre');
    Q = {}; S.pin = '';
    if (S.modulo === 'cf' || S.modulo === 'ctl') {            // Bandas entra sin clave
      const pin = $('#pin').value, boton = ev.target.querySelector('[type=submit]');
      if (!pin) return err('Escribe la clave');
      boton.disabled = true;
      const r = await api({accion: 'validarPin', rol: rolActual(), pin});
      boton.disabled = false;
      if (!r.ok) return err(r.error);
      S.pin = pin;
    }
    escribir('nombre', S.nombre); S.finca = S.fincaSel; render();
    enviarCola();
    cargarClientes().then(() => { const c = document.activeElement?.dataset?.combo; if (c && !$('#op_' + c)?.classList.contains('oculto')) abrirOpciones(c, document.activeElement.value); });
  } else if (ev.target.id === 'fingreso') {
    const numeros = llenas().sort((a, b) => a - b), coche = String(F.coche).trim();
    if (!numeros.length || !coche) return;
    if (elegidas().length) return toast(`Tiene proconas elegidas sin agregar (${elegidas().join(', ')}). Toque «Agregar» o quite la elección.`, 'warn');
    const conFlor = new Set(numeros.concat(Object.keys(ocupadas()))).size;
    if (conFlor < 18 && !confirm(`El coche ${coche} va SEMI LLENO: ${conFlor} de 18 proconas. ¿Subirlo así?`)) return;
    const ahora = new Date();
    const pedidos = numeros.map(n => {
      const d = F.lleno[n];
      return Object.assign({}, d, {accion: 'ingresar', op_id: nuevoId(), finca: S.finca, responsable: S.nombre, coche, procona: String(n), piso: pisoDe(n),
        tallos: Number(d.tallos), ramos: Number(d.ramos) || '', motivo: 'Sobrante', fecha_ingreso: ymd(ahora), ts_celular: ahora.toISOString()});
    });
    if (!escribir('cola', cola().concat(pedidos))) return;
    toast(`Guardado: coche ${coche}, ${pedidos.length} proconas, ${fi(pedidos.reduce((s, p) => s + (Number(p.ramos) || 0), 0))} ramos, ${fi(pedidos.reduce((s, p) => s + p.tallos, 0))} tallos`, 'ok');
    Q = {}; F = Object.assign(formNuevo(), {variedad: F.variedad, largo: F.largo, banda_origen: F.banda_origen, cliente_pedido: F.cliente_pedido});
    guardarBorrador();
    redibujarIngreso(); scrollTo(0, 0);
    enviarCola();
  } else if (ev.target.id === 'fegreso') {
    const g = grupos();
    const items = g.map((x, i) => ({coche: x.coche, piso: x.piso, procona: x.procona, variedad: x.variedad, largo: x.largo, tinte: x.tinte, gramaje: x.gramaje, tallos: aTallos(x, E.cant[i]), hay: x.tallos})).filter(x => x.tallos > 0);
    if (!E.coche) return err('Elige el coche');
    if (!items.length) return err('Escriba cuántos ramos salen');
    if (items.some(x => x.tallos > x.hay)) return err('Sin stock suficiente');
    if (!E.destino) return err('Elige a dónde va');
    const p = {accion: 'egresar', op_id: nuevoId(), finca: S.finca, responsable: S.nombre, destino: E.destino, banda_destino: E.banda_destino, cliente_pedido: E.cliente_pedido, obs: E.obs, ts_celular: new Date().toISOString(), items: items.map(({hay, ...x}) => x)};
    if (!escribir('egreso_pendiente', p)) return;
    $('#enviar').disabled = true;
    await mandarEgreso(p);
  }
});

/* Instalación: Chrome y Edge avisan cuando se puede; entonces aparece el botón en el inicio. */
let instalador = null;
addEventListener('beforeinstallprompt', ev => { ev.preventDefault(); instalador = ev; if (!S.finca) render(); });
addEventListener('appinstalled', () => { instalador = null; if (!S.finca) render(); });
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js');
render();
enviarCola();
