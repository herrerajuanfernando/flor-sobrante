/* Reglas de Flor Sobrante. Es el MISMO código en el servidor (Apps Script, archivo "Logica") y en el modo de prueba
   del navegador. No depende de Google ni del DOM: recibe un "almacén" con leer(), agregar(filas) y actualizar(id, cambios). */
var Logica = (function () {
  var COLUMNAS = ['id', 'op_id', 'tipo', 'lote_id', 'estado', 'fecha_ingreso', 'ts_celular', 'ts_servidor', 'finca', 'coche', 'piso', 'procona',
    'producto', 'variedad', 'largo', 'tinte', 'gramaje', 'empaque', 'ramos', 'tallos', 'banda_origen', 'motivo', 'banda_destino', 'destino',
    'cliente_pedido', 'responsable', 'revisado_por', 'revisado_ts', 'obs', 'comprobado_por', 'comprobado_ts'];
  var DIAS_POR_VENCER = 2, DIAS_VENCIDO = 3;
  // Tres usuarios: "registra" (Bandas, SIN clave: anota el sobrante), "control" (Flor Control, CON clave: comprueba o rechaza lo que anotó Bandas)
  // y "saca" (cuarto frío, CON clave: acepta lo ya comprobado, rechaza, egresa). Flujo: PENDIENTE → COMPROBADO → ACEPTADO.
  // null = lo puede ver cualquiera de los tres; una lista = lo pueden hacer varios roles.
  var ROL = {ingresar: 'registra', porComprobar: 'control', comprobar: 'control', porAceptar: 'saca', aceptar: 'saca', rechazar: ['control', 'saca'],
    egresar: 'saca', anularEgreso: 'saca', validarPin: null, hoy: null, inventario: null, clientes: null};

  function Rechazo(codigo, mensaje) { this.codigo = codigo; this.message = mensaje; }
  function falla(codigo, mensaje) { throw new Rechazo(codigo, mensaje); }
  function texto(v, max) { return String(v == null ? '' : v).trim().slice(0, max || 80); }
  function obligatorio(v, nombre) { var t = texto(v); if (!t) falla('DATOS', 'Falta ' + nombre); return t; }
  function entero(v, nombre, min, max) {
    var n = Number(v);
    if (Math.floor(n) !== n || n < min || n > max) falla('DATOS', nombre + ' debe ser un entero entre ' + min + ' y ' + max);
    return n;
  }
  function numeroDia(ymd) { var p = String(ymd).split('-'); return Date.UTC(+p[0], p[1] - 1, +p[2]) / 86400000; }
  function dias(desde, hasta) { return numeroDia(hasta) - numeroDia(desde); }
  function juliano(ymd) { return dias(String(ymd).slice(0, 4) + '-01-01', ymd) + 1; }
  function clave(f) { return [f.coche, f.piso || '', f.procona || '', f.variedad, f.largo, f.tinte, f.gramaje].join('|'); }

  /* R(l) = q(l) − Σ egresos de l, solo para lotes ACEPTADOS */
  function lotes(filas) {
    var usado = {};
    filas.forEach(function (f) { if (f.tipo === 'EGRESO' && f.estado !== 'ANULADO') usado[f.lote_id] = (usado[f.lote_id] || 0) + Number(f.tallos); });
    return filas.filter(function (f) { return f.tipo === 'INGRESO' && f.estado === 'ACEPTADO'; })
      .map(function (f) { return {fila: f, saldo: Number(f.tallos) - (usado[f.id] || 0)}; })
      .filter(function (l) { return l.saldo > 0; })
      .sort(function (a, b) {
        return a.fila.fecha_ingreso < b.fila.fecha_ingreso ? -1 : a.fila.fecha_ingreso > b.fila.fecha_ingreso ? 1 :
          String(a.fila.ts_servidor) < String(b.fila.ts_servidor) ? -1 : 1;
      });
  }

  function inventario(filas, finca, hoy) {
    var g = {};
    lotes(filas).forEach(function (l) {
      var f = l.fila; if (f.finca !== finca) return;
      var k = clave(f), d = dias(f.fecha_ingreso, hoy);
      var x = g[k] || (g[k] = {coche: f.coche, piso: f.piso || '', procona: f.procona || '', variedad: f.variedad, largo: f.largo, tinte: f.tinte, gramaje: f.gramaje, tallos: 0, ramos: 0, tpr: 0, dias: d, porVencer: 0, vencidos: 0, _r: 0, _sin: 0});
      x.tallos += l.saldo; x.dias = Math.max(x.dias, d);
      var tpr = Number(f.ramos) > 0 && Number(f.tallos) > 0 ? Number(f.tallos) / Number(f.ramos) : 0;   // tallos por ramo de ese ingreso
      if (tpr) x._r += l.saldo / tpr; else x._sin += l.saldo;
      if (d >= DIAS_VENCIDO) x.vencidos += l.saldo; else if (d === DIAS_POR_VENCER) x.porVencer += l.saldo;
    });
    return Object.keys(g).map(function (k) {
      var x = g[k];
      if (!x._sin && x._r > 0) { x.ramos = Math.ceil(x._r - 1e-9); x.tpr = Math.round(x.tallos / x.ramos) || 1; }   // solo si todos los ingresos traen ramos
      delete x._r; delete x._sin; return x;
    })
      .sort(function (a, b) { return String(a.coche).localeCompare(String(b.coche), 'es', {numeric: true}) || a.tinte.localeCompare(b.tinte); });
  }

  function nueva(base) {
    var f = {}; COLUMNAS.forEach(function (c) { f[c] = base[c] == null ? '' : base[c]; }); return f;
  }

  var acciones = {
    validarPin: function () { return {}; },

    ingresar: function (d, alm, ctx) {
      var op = obligatorio(d.op_id, 'identificador');
      var filas = alm.leer();
      if (filas.some(function (f) { return f.op_id === op; })) return {repetido: true};   // reenvío: no duplica
      var fecha = /^\d{4}-\d{2}-\d{2}$/.test(d.fecha_ingreso) && d.fecha_ingreso <= ctx.hoy ? d.fecha_ingreso : ctx.hoy;
      alm.agregar([nueva({
        id: op, op_id: op, tipo: 'INGRESO', lote_id: op, estado: 'PENDIENTE', fecha_ingreso: fecha, ts_celular: texto(d.ts_celular), ts_servidor: ctx.ahora,
        finca: obligatorio(d.finca, 'finca'), coche: obligatorio(d.coche, 'número de coche'), piso: texto(d.piso), procona: texto(d.procona),
        producto: 'Gypsophila', variedad: obligatorio(d.variedad, 'variedad'), largo: texto(d.largo), tinte: obligatorio(d.tinte, 'tinte'),
        gramaje: texto(d.gramaje), empaque: texto(d.empaque), ramos: d.ramos ? entero(d.ramos, 'Ramos', 1, 10000) : '',
        tallos: entero(d.tallos, 'Tallos', 1, 100000), banda_origen: obligatorio(d.banda_origen, 'banda de origen'),
        motivo: obligatorio(d.motivo, 'de dónde viene'), cliente_pedido: texto(d.cliente_pedido), responsable: obligatorio(d.responsable, 'nombre'), obs: texto(d.obs, 300)
      })]);
      return {};
    },

    hoy: function (d, alm, ctx) {
      var finca = obligatorio(d.finca, 'finca');
      return {movimientos: alm.leer().filter(function (f) { return f.finca === finca && (String(f.ts_servidor).slice(0, 10) === ctx.hoy || String(f.comprobado_ts).slice(0, 10) === ctx.hoy || String(f.revisado_ts).slice(0, 10) === ctx.hoy); }).reverse()};
    },

    // Flor Control ve lo recién anotado por Bandas; cuarto frío solo ve lo que Flor Control ya comprobó.
    porComprobar: function (d, alm) {
      return {lotes: alm.leer().filter(function (f) { return f.finca === d.finca && f.tipo === 'INGRESO' && f.estado === 'PENDIENTE'; })};
    },
    porAceptar: function (d, alm) {
      return {lotes: alm.leer().filter(function (f) { return f.finca === d.finca && f.tipo === 'INGRESO' && f.estado === 'COMPROBADO'; })};
    },

    comprobar: function (d, alm, ctx) { return revisar(d, alm, ctx, 'COMPROBADO'); },
    aceptar: function (d, alm, ctx) { return revisar(d, alm, ctx, 'ACEPTADO'); },
    rechazar: function (d, alm, ctx) { return revisar(d, alm, ctx, 'RECHAZADO'); },

    clientes: function (d, alm) { return {clientes: alm.clientes ? alm.clientes() : []}; },

    inventario: function (d, alm, ctx) { return {inventario: inventario(alm.leer(), obligatorio(d.finca, 'finca'), ctx.hoy), hoy: ctx.hoy}; },

    /* Deshace una salida completa: las filas quedan ANULADO (no se borran) y el saldo vuelve a sus lotes. */
    anularEgreso: function (d, alm, ctx) {
      var op = obligatorio(d.op, 'egreso'), persona = obligatorio(d.responsable, 'nombre');
      var filas = alm.leer().filter(function (f) { return f.tipo === 'EGRESO' && f.op_id === op && f.finca === d.finca; });
      if (!filas.length) falla('NO_EXISTE', 'Ese egreso no existe');
      var vivas = filas.filter(function (f) { return f.estado !== 'ANULADO'; });
      if (!vivas.length) return {repetido: true};
      vivas.forEach(function (f) { alm.actualizar(f.id, {estado: 'ANULADO', revisado_por: persona, revisado_ts: ctx.ahora}); });
      return {};
    },

    egresar: function (d, alm, ctx) {
      var op = obligatorio(d.op_id, 'identificador');
      var filas = alm.leer();
      if (filas.some(function (f) { return f.op_id === op; })) return {repetido: true};   // antes de mirar el stock
      var finca = obligatorio(d.finca, 'finca'), destino = obligatorio(d.destino, 'a dónde va');
      var persona = obligatorio(d.responsable, 'nombre');
      if (!d.items || !d.items.length) falla('DATOS', 'No hay cantidades para egresar');
      var abiertos = lotes(filas).filter(function (l) { return l.fila.finca === finca; });
      var salida = [];
      d.items.forEach(function (it) {
        var q = entero(it.tallos, 'Tallos', 1, 1000000), k = clave(it);
        var mios = abiertos.filter(function (l) { return clave(l.fila) === k; });
        var hay = mios.reduce(function (s, l) { return s + l.saldo; }, 0);
        if (q > hay) falla('SIN_STOCK', 'Sin stock: coche ' + it.coche + ', ' + it.tinte + ' tiene ' + hay + ' tallos y se piden ' + q);
        mios.forEach(function (l) {          // FIFO: primero el lote más antiguo
          var toma = Math.min(q, l.saldo); if (!toma) return;
          q -= toma; l.saldo -= toma;
          var o = l.fila;
          salida.push(nueva({
            id: op + '-' + (salida.length + 1), op_id: op, tipo: 'EGRESO', lote_id: o.id, estado: 'ACEPTADO', fecha_ingreso: o.fecha_ingreso,
            ts_celular: texto(d.ts_celular), ts_servidor: ctx.ahora, finca: finca, coche: o.coche, piso: o.piso, procona: o.procona,
            producto: o.producto, variedad: o.variedad, largo: o.largo, tinte: o.tinte, gramaje: o.gramaje, empaque: o.empaque, tallos: toma,
            banda_destino: texto(d.banda_destino), destino: destino, cliente_pedido: texto(d.cliente_pedido), responsable: persona, obs: texto(d.obs, 300)
          }));
        });
      });
      alm.agregar(salida);   // una sola escritura: o entra todo o nada
      return {filas: salida.length};
    }
  };

  function revisar(d, alm, ctx, estado) {
    var id = obligatorio(d.id, 'lote');
    var f = alm.leer().filter(function (x) { return x.id === id && x.tipo === 'INGRESO'; })[0];
    if (!f) falla('NO_EXISTE', 'Ese ingreso no existe');
    if (f.estado === estado) return {repetido: true};
    // Cada paso solo se da desde su estado: comprobar desde PENDIENTE, aceptar desde COMPROBADO,
    // rechazar: Flor Control desde PENDIENTE y cuarto frío desde COMPROBADO.
    var rol = d.rol, desde = estado === 'COMPROBADO' ? 'PENDIENTE' : estado === 'ACEPTADO' ? 'COMPROBADO' : rol === 'control' ? 'PENDIENTE' : 'COMPROBADO';
    if (f.estado !== desde) falla('ESTADO', 'Ese ingreso está ' + f.estado.toLowerCase() + (f.estado === 'PENDIENTE' ? ': falta que Flor Control lo compruebe' : ''));
    var persona = obligatorio(d.responsable, 'nombre'), cambios;
    if (estado === 'COMPROBADO') cambios = {estado: estado, comprobado_por: persona, comprobado_ts: ctx.ahora};
    else cambios = {estado: estado, revisado_por: persona, revisado_ts: ctx.ahora};
    if (estado === 'RECHAZADO') cambios.obs = [f.obs, 'Rechazado por ' + (rol === 'control' ? 'Flor Control' : 'cuarto frío') + ': ' + obligatorio(d.motivo_rechazo, 'motivo del rechazo')].filter(Boolean).join(' | ');
    alm.actualizar(id, cambios);
    return {};
  }

  /* ctx = {hoy: 'AAAA-MM-DD', ahora: 'AAAA-MM-DD HH:MM:SS', claveValida(pin, rol) -> 'OK' | 'MAL' | 'BLOQUEADA'} */
  function atender(pedido, alm, ctx) {
    try {
      var a = pedido && pedido.accion;
      if (!Object.prototype.hasOwnProperty.call(acciones, a)) falla('ACCION', 'Acción desconocida');
      var permitido = ROL[a], rol = pedido.rol;
      if (typeof permitido === 'string') rol = permitido;                                   // la acción pertenece a un solo rol
      else if (permitido && permitido.indexOf(rol) < 0) falla('PIN', 'Ese usuario no puede hacer esto');   // lista de roles
      if (rol !== 'registra' && rol !== 'saca' && rol !== 'control') falla('PIN', 'Falta indicar el usuario');
      if (rol === 'saca' || rol === 'control') {
        var r = ctx.claveValida(String(pedido.pin || ''), rol);
        if (r === 'BLOQUEADA') falla('PIN', 'Demasiados intentos con clave incorrecta. Espera 10 minutos.');
        if (r !== 'OK') falla('PIN', 'Clave incorrecta');
      }
      var res = acciones[a](pedido, alm, ctx);
      res.ok = true;
      return res;
    } catch (e) {
      if (e instanceof Rechazo) return {ok: false, codigo: e.codigo, error: e.message};
      throw e;
    }
  }

  /* Contenido del reporte diario. fecha = día que se reporta; el inventario es el saldo al generarlo. */
  function reporte(filas, fecha) {
    var fincas = [];
    filas.forEach(function (f) { if (fincas.indexOf(f.finca) < 0) fincas.push(f.finca); });
    var inv = [];
    fincas.sort().forEach(function (finca) { inventario(filas, finca, fecha).forEach(function (x) { x.finca = finca; inv.push(x); }); });
    var delDia = filas.filter(function (f) { return String(f.ts_servidor).slice(0, 10) === fecha; });
    var vivos = delDia.filter(function (f) { return f.estado !== 'ANULADO' && f.estado !== 'RECHAZADO'; });
    function suma(l, k) { return l.reduce(function (s, x) { return s + Number(x[k || 'tallos']); }, 0); }
    var egresos = {};
    vivos.forEach(function (f) { if (f.tipo === 'EGRESO') egresos[f.destino] = (egresos[f.destino] || 0) + Number(f.tallos); });
    var resumen = [
      ['Flor Sobrante · cuarto frío · ' + fecha, ''],
      ['Inventario actual (tallos)', suma(inv)],
      ['Coches con flor', Object.keys(inv.reduce(function (o, x) { o[x.finca + '|' + x.coche] = 1; return o; }, {})).length],
      ['Tallos vencidos (3+ días)', suma(inv, 'vencidos')],
      ['Tallos por vencer (2 días)', suma(inv, 'porVencer')],
      ['Ingresos del día (tallos)', suma(vivos.filter(function (f) { return f.tipo === 'INGRESO'; }))],
      ['Ingresos rechazados del día (tallos)', suma(delDia.filter(function (f) { return f.estado === 'RECHAZADO'; }))],
      ['Ingresos sin comprobar (tallos)', suma(filas.filter(function (f) { return f.tipo === 'INGRESO' && f.estado === 'PENDIENTE'; }))],
      ['Ingresos comprobados sin aceptar (tallos)', suma(filas.filter(function (f) { return f.tipo === 'INGRESO' && f.estado === 'COMPROBADO'; }))]
    ].concat(Object.keys(egresos).sort().map(function (k) { return ['Egresos del día · ' + k, egresos[k]]; }));
    var hojaInv = [['Finca', 'Coche', 'Piso', 'Procona', 'Variedad', 'Largo', 'Tinte', 'Gramaje', 'Tallos', 'Días en CF']]
      .concat(inv.map(function (x) { return [x.finca, x.coche, x.piso, x.procona, x.variedad, x.largo, x.tinte, x.gramaje, x.tallos, x.dias]; }));
    var cols = ['ts_servidor', 'tipo', 'estado', 'finca', 'responsable', 'coche', 'piso', 'procona', 'variedad', 'tinte', 'gramaje', 'empaque', 'ramos', 'tallos',
      'banda_origen', 'motivo', 'banda_destino', 'destino', 'cliente_pedido', 'comprobado_por', 'comprobado_ts', 'revisado_por', 'revisado_ts', 'obs'];
    var hojaMov = [cols].concat(delDia.map(function (f) { return cols.map(function (c) { return f[c]; }); }));
    return {nombre: 'flor_sobrante_' + fecha, resumen: resumen, hojas: [{nombre: 'Resumen', filas: resumen}, {nombre: 'Inventario', filas: hojaInv}, {nombre: 'Movimientos del día', filas: hojaMov}]};
  }

  return {reporte: reporte, COLUMNAS: COLUMNAS, atender: atender, inventario: inventario, dias: dias, juliano: juliano};
})();
