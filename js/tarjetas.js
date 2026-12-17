/* ---------------------------------------------------------------------------
   tarjetas.js — La pestaña «Tarjetas»: lo que se va a pagar en cada fecha de
   pago de cada tarjeta de crédito, y el formulario para darlas de alta.

   Los datos y las cuentas viven en store.js (sección «tarjetas de crédito»);
   aquí sólo se pintan. Las decisiones, en NOTAS §6terdecies:

   - Cuentan sólo las compras que llegaron por el correo, reconocidas por
     banco + últimos 4 dígitos. Las apuntadas a mano no.
   - Colones y dólares por separado, sin convertir, como el estado de cuenta.
   - Es una ESTIMACIÓN: se usa la fecha de la compra, y el banco a veces la
     registra un día o dos después. Una compra justo en el corte puede caer en
     el estado siguiente. La pantalla lo dice.
--------------------------------------------------------------------------- */

(function (global) {
  'use strict';

  const el = D.el;

  // El periodo que se está mirando en cada tarjeta (la fecha en que empieza).
  // Sin ancla, el periodo en curso. Igual que en los presupuestos.
  const anclas = {};

  // El formulario a medias, y lo que llega de «Registrar» en la lista de
  // tarjetas sin registrar. La semilla se gasta al usarse.
  let borrador = null;
  let semilla = null;

  function olvidarBorrador() { borrador = null; }

  function h() { return Views.helpers; }

  function nombreDe(t) { return t.nombre || t.banco; }

  function textoDeFechas(t) {
    return 'Corte el día ' + t.diaCorte + ' · ' +
      (t.modo === 'despues' ? 'pago ' + t.diasDespues + ' días después' : 'pago el día ' + t.diaPago);
  }

  /* Los dos saldos por separado: «₡84.300» y «$45,00». Una moneda sin nada no
     se enseña; sin nada en ninguna, `null`. */
  function importes(tot) {
    const partes = [];
    if (tot.CRC) partes.push(D.dinero(tot.CRC, 'CRC'));
    if (tot.USD) partes.push(D.dinero(tot.USD, 'USD'));
    return partes.length ? partes : null;
  }

  function cuandoEs(iso) {
    const n = D.diasEntre(D.hoy(), iso) - 1;
    if (n === 0) return 'hoy';
    if (n === 1) return 'mañana';
    if (n > 1) return 'en ' + n + ' días';
    if (n === -1) return 'ayer';
    return 'hace ' + (-n) + ' días';
  }

  /* El pago que toca ahora y el periodo que sigue sumando.

     Si el último corte ya pasó pero su pago no, hay un estado CERRADO por
     pagar: es el número que más importa, porque ya no se mueve. El periodo en
     curso se enseña igual, debajo, con «llevas». */
  function pagosDe(t) {
    const hoy = D.hoy();
    const enCurso = Store.cicloDeTarjeta(t, hoy);
    const anterior = Store.cicloDeTarjetaVecino(t, enCurso, -1);
    return { porPagar: hoy <= anterior.pago ? anterior : null, enCurso: enCurso };
  }

  /* ---------- la lista: una tarjeta por titular ------------------------------ */

  function lista() {
    const tarjetas = Store.tarjetas();
    const sueltas = Store.tarjetasSinRegistrar();

    const nueva = el('a.btn.btn-small', { href: '#/tarjeta-nueva', text: '+ Nueva' });

    if (!tarjetas.length) {
      return el('div', [
        h().header('Tarjetas', 'Lo que vas a pagar en cada fecha de pago'),
        h().vacio('Registra tus tarjetas de crédito',
          'Con el banco, los últimos 4 dígitos, las adicionales y las fechas de corte y de pago, ' +
          'las compras que llegan por el correo se reparten solas y ves cuánto vas a pagar.',
          el('a.btn.btn-primary', { href: '#/tarjeta-nueva', text: 'Registrar una tarjeta' })),
        sinRegistrar(sueltas)
      ]);
    }

    return el('div', [
      h().header('Tarjetas', 'Lo que vas a pagar en cada fecha de pago', nueva),
      el('ul.tarjeta-list', tarjetas.map(tarjetaDeLista)),
      sinRegistrar(sueltas),
      el('p.hint.tarjeta-aviso', {
        text: 'Son estimaciones: suman las compras que llegaron por el correo según su fecha. ' +
          'El banco a veces registra una compra uno o dos días después, así que una compra ' +
          'hecha justo el día de corte puede salir en el estado siguiente. No incluyen ' +
          'intereses, cuotas, comisiones ni anulaciones.'
      })
    ]);
  }

  function tarjetaDeLista(t) {
    const p = pagosDe(t);
    const bloques = [];

    if (p.porPagar) {
      const r = Store.resumenDeTarjeta(t, p.porPagar);
      bloques.push(bloqueDePago('is-proximo',
        'Pagar el ' + D.fechaMedia(p.porPagar.pago) + ' (' + cuandoEs(p.porPagar.pago) + ')',
        'Cortó el ' + D.fechaCorta(p.porPagar.fin),
        importes(r.totales), 'Sin compras'));
    }

    const r = Store.resumenDeTarjeta(t, p.enCurso);
    bloques.push(bloqueDePago('',
      'En curso: se paga el ' + D.fechaMedia(p.enCurso.pago),
      'Corta el ' + D.fechaCorta(p.enCurso.fin) + ' (' + cuandoEs(p.enCurso.fin) + ') · llevas',
      importes(r.totales), 'Nada todavía'));

    return el('li', [
      el('a.tarjeta-card', { href: '#/tarjeta/' + t.id }, [
        el('div.tarjeta-head', [
          el('span.banco-chip', { text: t.banco }),
          el('strong.tarjeta-nombre', { text: t.nombre || ('****' + t.ultimos4) }),
          t.nombre ? el('span.ref', { text: '****' + t.ultimos4 }) : null,
          el('span.aviso-flecha', { text: '›' })
        ]),
        el('p.hint', {
          text: textoDeFechas(t) + (t.adicionales.length
            ? ' · ' + t.adicionales.length + (t.adicionales.length === 1 ? ' adicional' : ' adicionales') : '')
        })
      ].concat(bloques))
    ]);
  }

  function bloqueDePago(clase, titulo, detalle, partes, nada) {
    return el('div.pago-bloque', { class: 'pago-bloque' + (clase ? ' ' + clase : '') }, [
      el('div.pago-texto', [
        el('span.pago-titulo', { text: titulo }),
        el('span.pago-detalle', { text: detalle })
      ]),
      el('div.pago-montos', partes
        ? partes.map((x) => el('span.pago-v', { text: x }))
        : [el('span.pago-nada', { text: nada })])
    ]);
  }

  /* Compras del correo con una tarjeta que no está registrada. Sin esto, una
     tarjeta nueva o una adicional olvidada dejaría compras fuera de las
     cuentas sin que nada lo dijera. */
  function sinRegistrar(grupos) {
    if (!grupos.length) return null;
    return el('section.card', [
      el('h2.card-title', { text: 'Compras con tarjetas sin registrar' }),
      el('p.hint', {
        text: 'Estas compras del correo no cuentan en ninguna tarjeta. Si es una adicional, ' +
          'añade sus 4 dígitos dentro de su tarjeta titular.'
      }),
      el('ul.suelta-list', grupos.map((g) => el('li.suelta', [
        el('div.suelta-texto', [
          el('strong', { text: g.banco + ' ****' + g.ultimos4 }),
          el('span', {
            text: g.n + (g.n === 1 ? ' compra' : ' compras') + ' · la última el ' + D.fechaMedia(g.ultima)
          })
        ]),
        el('button.btn.btn-small', {
          type: 'button', text: 'Registrar',
          onclick: () => {
            semilla = { banco: g.banco, ultimos4: g.ultimos4 };
            borrador = null;
            location.hash = '#/tarjeta-nueva';
          }
        })
      ])))
    ]);
  }

  /* ---------- una tarjeta: periodo a periodo -------------------------------- */

  function detalle(id) {
    const t = Store.tarjeta(id);
    if (!t) {
      return el('div', [
        h().header('Tarjeta no encontrada'),
        el('a.btn', { href: '#/tarjetas', text: 'Volver' })
      ]);
    }

    const hoy = D.hoy();
    const ciclo = Store.cicloDeTarjeta(t, anclas[id] || hoy);
    const r = Store.resumenDeTarjeta(t, ciclo);
    const partes = importes(r.totales);

    let estado;
    if (hoy < ciclo.inicio) estado = 'Todavía no ha empezado';
    else if (hoy <= ciclo.fin) estado = 'En curso: sigue sumando compras hasta el corte';
    else if (hoy <= ciclo.pago) estado = 'Cerrado · se paga ' + cuandoEs(ciclo.pago);
    else estado = 'Cerrado · la fecha de pago ya pasó';

    return el('div', [
      h().volver('#/tarjetas', 'Tarjetas'),
      h().header(nombreDe(t), t.banco + ' ****' + t.ultimos4,
        el('a.btn.btn-small', { href: '#/tarjeta-editar/' + t.id, text: 'Editar' })),

      navegador(t, ciclo),

      el('section.card.balance', [
        el('div.pago-grande', partes
          ? partes.map((x) => el('span.balance-v', { text: x }))
          : [el('span.balance-v.pago-cero', { text: 'Sin compras' })]),
        el('span.balance-l', {
          text: (hoy >= ciclo.inicio && hoy <= ciclo.fin ? 'Llevas, para pagar el ' : 'Para pagar el ') +
            D.fechaLarga(ciclo.pago)
        }),
        el('p.hint', { text: estado + '. Corte el ' + D.fechaMedia(ciclo.fin) + '.' })
      ]),

      seccionDeCompras(t, r),

      el('p.hint.tarjeta-aviso', {
        text: 'Es una estimación con las compras que llegaron por el correo. Una compra hecha ' +
          'justo el día de corte puede salir en el estado siguiente.'
      })
    ]);
  }

  function navegador(t, ciclo) {
    const hoyDentro = D.hoy() >= ciclo.inicio && D.hoy() <= ciclo.fin;
    const ir = (c) => { anclas[t.id] = c.inicio; App.render(); };
    return el('div.cycle-nav', [
      el('button.cycle-btn', {
        type: 'button', text: '‹', 'aria-label': 'Periodo anterior',
        onclick: () => ir(Store.cicloDeTarjetaVecino(t, ciclo, -1))
      }),
      el('div.cycle-label', [
        el('strong', { text: ciclo.etiqueta }),
        hoyDentro ? el('span.cycle-now', { text: 'periodo actual' }) :
          el('button.link-today', {
            type: 'button', text: 'Ir al actual',
            onclick: () => { delete anclas[t.id]; App.render(); }
          })
      ]),
      el('button.cycle-btn', {
        type: 'button', text: '›', 'aria-label': 'Periodo siguiente',
        onclick: () => ir(Store.cicloDeTarjetaVecino(t, ciclo, +1))
      })
    ]);
  }

  /* ---------- las compras del periodo, y cómo estrecharlas -------------------

     Dos filtros, que se suman:

     - **De quién**: tocar una fila de «Por tarjeta» deja sólo las compras de
       la titular o de esa adicional. Tocarla otra vez, o «Todas», lo quita.
     - **Por palabra**: el mismo buscador que la ficha de un presupuesto y la
       búsqueda general, con Buscar/Excluir (`Views.helpers.selectorDeModo`,
       `filtrarPorTexto`). Así «amaz» funciona igual en los tres sitios.

     Se recuerdan por tarjeta mientras la app está abierta, también al cambiar
     de periodo: se está mirando «lo de Ana» o «lo de Amazon» mes a mes.

     Escribir no pasa por `App.render()`: el campo perdería el foco y en el
     móvil se cerraría el teclado. Se repintan a mano el desglose y la lista. */
  const filtros = {};

  function filtroDe(id) {
    if (!filtros[id]) filtros[id] = { quien: '', texto: '', modo: 'buscar', monedas: { CRC: true, USD: true } };
    return filtros[id];
  }

  // 'titular', o el id de la adicional con que se pagó: las mismas claves que
  // las filas de `Store.resumenDeTarjeta`.
  function claveDeCompra(g) {
    const pagada = Store.tarjetaDeGasto(g);
    const quien = pagada ? Store.identificarTarjeta(pagada.banco, pagada.ultimos4) : null;
    return quien && quien.adicional ? quien.adicional.id : 'titular';
  }

  function seccionDeCompras(t, r) {
    const f = filtroDe(t.id);
    // Una adicional que se quitó de la tarjeta ya no puede estar elegida.
    if (f.quien && !r.filas.some((x) => x.clave === f.quien)) f.quien = '';
    const conDesglose = t.adicionales.length > 0;

    const listaDesglose = el('ul.desglose-list');

    const titulo = el('h2.card-title');
    const todas = el('button.link-soft.link-boton', {
      type: 'button', text: 'Todas', onclick: () => { f.quien = ''; pintar(); }
    });

    const campo = el('input.busca-campo', {
      type: 'text', value: f.texto,
      placeholder: 'Buscar comercio, nota o categoría',
      autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search',
      'aria-label': 'Buscar en las compras de la tarjeta',
      oninput: () => { f.texto = campo.value; pintar(); }
    });
    const borrar = el('button.busca-x', {
      type: 'button', 'aria-label': 'Borrar la búsqueda', text: '✕',
      onclick: () => { campo.value = ''; f.texto = ''; campo.focus(); pintar(); }
    });
    const buscador = el('div.buscador', [campo, borrar]);
    const selector = h().selectorDeModo(campo, buscador, (m) => { f.modo = m; pintar(); });
    selector.marcar(f.modo);
    /* Por moneda: ₡ y $, encendidos los dos al principio. Apagar uno deja
       sólo las compras de la otra moneda, para verlas por separado (lo pidió
       el usuario). Los dos apagados no se permite: no enseñaría nada, y es más
       fácil de entender que el último encendido no se pueda apagar. */
    const MONEDAS = [{ moneda: 'CRC', signo: '₡', nombre: 'colones' }, { moneda: 'USD', signo: '$', nombre: 'dólares' }];
    const botonesMoneda = MONEDAS.map((m) => el('button.moneda-filtro', {
      type: 'button', text: m.signo,
      onclick: () => {
        const otra = m.moneda === 'CRC' ? 'USD' : 'CRC';
        if (f.monedas[m.moneda] && !f.monedas[otra]) return;
        f.monedas[m.moneda] = !f.monedas[m.moneda];
        pintar();
      }
    }));
    const filaBusca = el('div.busca-con-monedas', [buscador, el('div.monedas-filtro', botonesMoneda)]);
    const filtroTexto = el('div.filtro-texto', [selector, filaBusca]);
    filtroTexto.hidden = !r.n;

    const chapa = el('p.filtro-dia');
    const suma = el('p.filtro-busca');
    const cajaLista = el('div');

    // Cuánto es de la titular y de cada adicional. Las que no gastaron salen
    // con «Nada»: así se ve que no gastaron, en vez de desaparecer.
    function filaDeDesglose(x) {
      const elegida = f.quien === x.clave;
      return el('li', [el('button.desglose', {
        type: 'button',
        class: 'desglose' + (elegida ? ' is-elegido' : ''),
        'aria-pressed': elegida ? 'true' : 'false',
        onclick: () => { f.quien = elegida ? '' : x.clave; pintar(); }
      }, [
        el('div.desglose-texto', [
          el('strong', { text: x.nombre }),
          el('span', { text: '****' + x.ultimos4 + (x.n ? ' · ' + x.n + (x.n === 1 ? ' compra' : ' compras') : '') })
        ]),
        el('div.pago-montos', (importes(x) || ['Nada']).map((v) => el('span.pago-v', { text: v })))
      ])]);
    }

    function nadaQueEnsenar(escrito, fila, unaMoneda) {
      const de = (fila ? ' de ' + fila.nombre : '') + (unaMoneda ? ' en ' + unaMoneda.nombre : '');
      if (unaMoneda && !escrito) return 'No hay compras' + de + ' en este periodo.';
      if (escrito && f.modo === 'excluir') return 'Todas las compras' + de + ' dicen ' + h().palabrasConO(escrito) + '.';
      if (escrito) return 'Ninguna compra' + de + ' dice «' + escrito + '».';
      if (fila) return fila.nombre + ' no tiene compras en este periodo.';
      return 'No hay compras del correo con esta tarjeta en este periodo.';
    }

    function pintar() {
      const escrito = f.texto.trim();
      const fila = f.quien ? r.filas.find((x) => x.clave === f.quien) : null;
      const deQuien = fila ? r.gastos.filter((g) => claveDeCompra(g) === f.quien) : r.gastos;
      // Con una sola moneda encendida, la que es; con las dos, ninguna filtra.
      const unaMoneda = f.monedas.CRC && f.monedas.USD ? null
        : MONEDAS.find((m) => f.monedas[m.moneda]);
      const enMoneda = unaMoneda ? deQuien.filter((g) => g.moneda === unaMoneda.moneda) : deQuien;
      const vistos = h().filtrarPorTexto(enMoneda, escrito, f.modo);

      botonesMoneda.forEach((b, i) => {
        const on = !!f.monedas[MONEDAS[i].moneda];
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.setAttribute('aria-label', (on ? 'Ocultar' : 'Mostrar') + ' las compras en ' + MONEDAS[i].nombre);
      });

      titulo.textContent = 'Compras' + (vistos.length ? ' (' + vistos.length + ')' : '');
      todas.hidden = !fila;
      chapa.hidden = !fila;
      if (fila) chapa.textContent = 'Solo ' + fila.nombre + ' ****' + fila.ultimos4;

      // Filtrando, lo que se quiere saber es cuánto suma lo que salió. En
      // colones y dólares por separado, como todo en esta pestaña.
      suma.hidden = !((escrito || fila || unaMoneda) && vistos.length);
      if (!suma.hidden) {
        const tot = { CRC: 0, USD: 0 };
        vistos.forEach((g) => { tot[g.moneda] = (tot[g.moneda] || 0) + g.monto; });
        const texto = (importes(tot) || [D.dinero(0, 'CRC')]).join(' · ');
        suma.textContent = escrito && f.modo === 'excluir'
          ? 'Sin ' + h().palabrasConO(escrito) + ': ' + texto
          : 'Suman ' + texto;
      }
      borrar.hidden = !escrito;

      if (conDesglose) {
        D.clear(listaDesglose);
        r.filas.forEach((x) => listaDesglose.appendChild(filaDeDesglose(x)));
      }

      D.clear(cajaLista);
      cajaLista.appendChild(vistos.length
        ? listaDeCompras(vistos, t)
        : el('p.muted', { text: nadaQueEnsenar(escrito, fila, unaMoneda) }));
    }

    pintar();

    return el('div.secciones-tarjeta', [
      conDesglose ? el('section.card', [
        el('div.card-head', [
          el('h2.card-title', { text: 'Por tarjeta' }),
          el('span.hint', { text: 'Toca una para filtrar' })
        ]),
        listaDesglose
      ]) : null,
      el('section.card', [
        el('div.card-head', [titulo, todas]),
        filtroTexto, chapa, suma, cajaLista
      ])
    ]);
  }

  function listaDeCompras(gastos, t) {
    const grupos = [];
    gastos.forEach((g) => {
      const ultimo = grupos[grupos.length - 1];
      if (ultimo && ultimo.fecha === g.fecha) ultimo.items.push(g);
      else grupos.push({ fecha: g.fecha, items: [g] });
    });

    return el('div.day-groups', grupos.map((grupo) => el('div.day-group', [
      el('div.day-head', [el('span', { text: h().etiquetaDeDia(grupo.fecha) })]),
      el('ul.gasto-list', grupo.items.map((g) => filaDeCompra(g, t)))
    ])));
  }

  function filaDeCompra(g, t) {
    const cat = Store.categoria(g.categoria);
    const pagada = Store.tarjetaDeGasto(g);
    const quien = pagada ? Store.identificarTarjeta(pagada.banco, pagada.ultimos4) : null;
    // Con adicionales, cada fila dice con cuál se pagó.
    const conQue = t.adicionales.length && pagada
      ? ((quien && quien.adicional ? (quien.adicional.nombre || 'Adicional') : 'Titular') + ' ****' + pagada.ultimos4)
      : '';

    return el('li', [
      el('a.gasto-row', { href: '#/gasto/' + g.id + '/tarjeta/' + t.id }, [
        el('span.gasto-emoji', { style: { background: cat.color + '22' }, text: cat.emoji }),
        el('div.gasto-main', [
          el('span.gasto-name', { text: g.comercio || cat.nombre }),
          el('span.gasto-meta', {
            text: (g.hora ? g.hora + ' · ' : '') + (conQue ? conQue + ' · ' : '') + cat.nombre +
              (Store.esSoloTarjeta(g) ? ' · sin presupuesto' : '')
          })
        ]),
        el('div.gasto-amount', [el('span.gasto-v', { text: D.dinero(g.monto, g.moneda) })])
      ])
    ]);
  }

  /* ---------- el formulario -------------------------------------------------

     Regla de la casa: nada se guarda sin pulsar Guardar. El borrador es una
     copia propia —también de cada adicional, que son objetos—, así que
     Cancelar deja la tarjeta como estaba (NOTAS §5, «borradores»).

     Escribir no redibuja la pantalla (el campo perdería el foco y el teclado
     se cerraría); sólo añadir o quitar una adicional y cambiar el modo de las
     fechas, que cambian qué campos hay. */
  function formulario(id) {
    const editando = !!id;
    const marca = id || 'nueva';

    if (!borrador || borrador.__marca !== marca) {
      const base = editando ? Store.tarjeta(id) : null;
      if (editando && !base) {
        return el('div', [h().header('Tarjeta no encontrada'), el('a.btn', { href: '#/tarjetas', text: 'Volver' })]);
      }
      borrador = base ? JSON.parse(JSON.stringify(base)) : {
        banco: Bancos.NOMBRES[0], nombre: '', ultimos4: '',
        modo: 'dias', diaCorte: '', diaPago: '', diasDespues: '15',
        presupuestoId: null, adicionales: []
      };
      if (!base && semilla) {
        borrador.banco = semilla.banco;
        borrador.ultimos4 = semilla.ultimos4;
        semilla = null;
      }
      borrador.__marca = marca;
    }
    const b = borrador;
    const volverA = editando ? '#/tarjeta/' + id : '#/tarjetas';

    // Un banco que no esté en la lista (llegado de una compra) se respeta.
    const bancos = Bancos.NOMBRES.indexOf(b.banco) >= 0 || !b.banco ? Bancos.NOMBRES : Bancos.NOMBRES.concat([b.banco]);
    const selBanco = el('select', { onchange: (e) => { b.banco = e.target.value; } },
      bancos.map((n) => el('option', { value: n, text: n })));
    selBanco.value = b.banco;

    const ejemplo = el('p.field-help.tarjeta-ejemplo');

    /* Lo que van a dar esas fechas, dicho con fechas de verdad: «el periodo de
       ahora va del 19 nov al 18 dic y se paga el 2 ene». Es la manera de ver
       si se ha entendido bien la regla sin esperar a fin de mes. */
    function pintarEjemplo() {
      const corte = Number(b.diaCorte);
      const pago = Number(b.diaPago);
      const despues = Number(b.diasDespues);
      const bien = corte >= 1 && corte <= 31 &&
        (b.modo === 'despues' ? despues >= 1 && despues <= 60 : pago >= 1 && pago <= 31);
      if (!bien) {
        ejemplo.textContent = 'Escribe los días para ver cómo quedan los periodos.';
        return;
      }
      const c = Store.cicloDeTarjeta({ modo: b.modo, diaCorte: corte, diaPago: pago, diasDespues: despues }, D.hoy());
      ejemplo.textContent = 'Con esto, el periodo de ahora va del ' + D.fechaMedia(c.inicio) +
        ' al ' + D.fechaMedia(c.fin) + ' y se paga el ' + D.fechaMedia(c.pago) + '.';
    }

    const numero = (valor, max, alCambiar, aria) => el('input', {
      type: 'text', inputmode: 'numeric', value: valor === '' || valor == null ? '' : String(valor),
      placeholder: '1–' + max, 'aria-label': aria, maxlength: String(max).length,
      oninput: (e) => { alCambiar(e.target.value.replace(/\D/g, '')); pintarEjemplo(); }
    });

    const presupuestos = Store.presupuestos();
    const opcionesDePresupuesto = (vacio, actual) => {
      const lista = presupuestos.slice();
      const extra = actual && actual !== Store.SOLO_TARJETA && !lista.some((p) => p.id === actual)
        ? Store.presupuesto(actual) : null;
      if (extra) lista.push(extra);
      // La última opción es «ninguno»: las compras se proponen sin presupuesto,
      // sólo para que cuenten en la tarjeta (store.js, `SOLO_TARJETA`).
      return [el('option', { value: '', text: vacio })]
        .concat(lista.map((p) => el('option', { value: p.id, text: (p.emoji ? p.emoji + ' ' : '') + p.nombre })))
        .concat([el('option', { value: Store.SOLO_TARJETA, text: '💳 Ninguno: solo registrar en la tarjeta' })]);
    };
    const selPre = el('select', { onchange: (e) => { b.presupuestoId = e.target.value || null; } },
      opcionesDePresupuesto('Ninguno', b.presupuestoId));
    selPre.value = b.presupuestoId || '';

    const filasAdicionales = b.adicionales.map((a, i) => {
      const sel = el('select.adicional-pre', {
        'aria-label': 'Presupuesto de esta adicional',
        onchange: (e) => { a.presupuestoId = e.target.value || null; }
      }, opcionesDePresupuesto('El de la titular', a.presupuestoId));
      sel.value = a.presupuestoId || '';
      return el('div.adicional-edit', [
        el('div.adicional-campos', [
          el('input.adicional-nombre', {
            type: 'text', value: a.nombre || '', placeholder: 'Nombre (opcional)', 'aria-label': 'Nombre de la adicional',
            oninput: (e) => { a.nombre = e.target.value; }
          }),
          el('input.adicional-digitos', {
            type: 'text', inputmode: 'numeric', maxlength: '4', value: a.ultimos4 || '',
            placeholder: '1234', 'aria-label': 'Últimos 4 dígitos de la adicional',
            oninput: (e) => { a.ultimos4 = e.target.value.replace(/\D/g, ''); }
          }),
          sel
        ]),
        el('button.adicional-quitar', {
          type: 'button', text: '✕', 'aria-label': 'Quitar esta adicional',
          onclick: () => { b.adicionales.splice(i, 1); App.render(); }
        })
      ]);
    });

    const vista = el('div', [
      h().volver(volverA),
      h().header(editando ? 'Editar tarjeta' : 'Nueva tarjeta'),

      el('section.card', [
        h().campo('Banco', selBanco, 'El que manda el correo de la compra.'),
        h().campo('Nombre (opcional)', el('input', {
          type: 'text', value: b.nombre || '', placeholder: 'Visa Oro',
          oninput: (e) => { b.nombre = e.target.value; }
        })),
        h().campo('Últimos 4 dígitos de la titular', el('input', {
          type: 'text', inputmode: 'numeric', maxlength: '4', value: b.ultimos4 || '', placeholder: '1234',
          oninput: (e) => { b.ultimos4 = e.target.value.replace(/\D/g, ''); }
        }))
      ]),

      el('section.card', [
        el('h2.card-title', { text: 'Corte y pago' }),
        h().segmentado([
          { valor: 'dias', texto: 'Días fijos del mes' },
          { valor: 'despues', texto: 'Días después del corte' }
        ], b.modo, (v) => { b.modo = v; App.render(); }),
        el('div.tarjeta-fechas', [
          h().campo('Día de corte', numero(b.diaCorte, 31, (v) => { b.diaCorte = v; }, 'Día de corte')),
          b.modo === 'despues'
            ? h().campo('Días hasta el pago', numero(b.diasDespues, 60, (v) => { b.diasDespues = v; }, 'Días hasta el pago'))
            : h().campo('Día de pago', numero(b.diaPago, 31, (v) => { b.diaPago = v; }, 'Día de pago'))
        ]),
        ejemplo
      ]),

      el('section.card', [
        el('h2.card-title', { text: 'Adicionales' }),
        filasAdicionales.length ? el('div.adicional-lista', filasAdicionales)
          : el('p.muted', { text: 'Ninguna. Sus compras se reconocen por sus propios 4 dígitos.' }),
        el('button.btn.btn-small.btn-anadir', {
          type: 'button', text: '+ Añadir adicional',
          onclick: () => {
            b.adicionales.push({ id: Store.uid('adi'), nombre: '', ultimos4: '', presupuestoId: null });
            App.render();
            // El teclado se abre en la fila nueva: si no, hay que buscarla.
            setTimeout(() => {
              const filas = document.querySelectorAll('.adicional-edit .adicional-nombre');
              if (filas.length) filas[filas.length - 1].focus();
            }, 0);
          }
        })
      ]),

      el('section.card', [
        h().campo('Presupuesto que se sugiere', selPre,
          'Al llegar una compra de esta tarjeta por el correo, la bandeja propone este presupuesto. ' +
          'Tú lo confirmas o lo cambias. Con «solo registrar en la tarjeta», la compra se propone ' +
          'sin presupuesto: cuenta aquí, pero no descuenta de ninguno. Las adicionales usan lo ' +
          'mismo, salvo que les elijas otra cosa.')
      ]),

      el('div.sticky-save', [
        el('div.form-actions', [
          el('a.btn', { href: volverA, text: 'Cancelar' }),
          el('button.btn.btn-primary', { type: 'button', text: 'Guardar', onclick: () => guardar(id) })
        ])
      ]),

      editando ? el('button.btn.btn-danger.btn-block', {
        type: 'button', text: 'Borrar esta tarjeta',
        onclick: () => {
          if (!confirm('¿Borrar la tarjeta «' + nombreDe(Store.tarjeta(id)) + '»? ' +
            'Las compras no se borran: sólo dejan de sumarse aquí.')) return;
          Store.deleteTarjeta(id);
          borrador = null;
          location.hash = '#/tarjetas';
        }
      }) : null
    ]);

    pintarEjemplo();
    return vista;
  }

  /* Antes de guardar se comprueba todo lo que haría que una compra se
     reconociera mal: dígitos incompletos, repetidos dentro de la tarjeta, o
     que ya son de otra tarjeta del mismo banco. Dos tarjetas con los mismos
     dígitos en el mismo banco se quitarían las compras la una a la otra. */
  function guardar(id) {
    const b = borrador;
    const corte = Number(b.diaCorte);
    if (!(corte >= 1 && corte <= 31)) { alert('El día de corte tiene que ser un número del 1 al 31.'); return; }
    if (b.modo === 'despues') {
      const n = Number(b.diasDespues);
      if (!(n >= 1 && n <= 60)) { alert('Los días hasta el pago tienen que ser un número del 1 al 60.'); return; }
    } else {
      const p = Number(b.diaPago);
      if (!(p >= 1 && p <= 31)) { alert('El día de pago tiene que ser un número del 1 al 31.'); return; }
    }
    if (!/^\d{4}$/.test(b.ultimos4 || '')) { alert('Los últimos dígitos de la titular tienen que ser 4 números.'); return; }

    // Una fila de adicional sin nada escrito se quita sin más; con algo
    // escrito, tiene que llevar sus 4 dígitos.
    const adicionales = b.adicionales.filter((a) => (a.nombre || '').trim() || a.ultimos4);
    const mala = adicionales.find((a) => !/^\d{4}$/.test(a.ultimos4 || ''));
    if (mala) {
      alert('A la adicional ' + (mala.nombre ? '«' + mala.nombre + '» ' : '') + 'le faltan sus 4 dígitos.');
      return;
    }

    const todos = [b.ultimos4].concat(adicionales.map((a) => a.ultimos4));
    const repetido = todos.find((d, i) => todos.indexOf(d) !== i);
    if (repetido) { alert('Los dígitos ' + repetido + ' están puestos dos veces en esta tarjeta.'); return; }

    for (const d of todos) {
      const dueno = Store.duenoDeDigitos(b.banco, d, id);
      if (dueno) {
        alert('Los dígitos ' + d + ' ya son de la tarjeta «' + nombreDe(dueno.tarjeta) + '» de ' +
          dueno.tarjeta.banco + (dueno.adicional ? ' (una adicional)' : '') + '.');
        return;
      }
    }

    const datos = Object.assign({}, b, { adicionales: adicionales });
    delete datos.__marca;
    const t = id ? Store.updateTarjeta(id, datos) : Store.addTarjeta(datos);
    borrador = null;
    location.hash = '#/tarjeta/' + t.id;
  }

  global.Tarjetas = { lista, detalle, formulario, olvidarBorrador };

})(window);
