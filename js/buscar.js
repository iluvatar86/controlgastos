/* ---------------------------------------------------------------------------
   buscar.js — Buscar gastos en los últimos 30, 60 o 90 días.

   El buscador de la ficha de un presupuesto mira sólo el periodo abierto. Éste
   contesta otra pregunta: «¿cuánto llevo en Amazon en los últimos tres
   meses?», sea del presupuesto que sea. Por eso:

   - Mira TODOS los gastos, también los de presupuestos cerrados. A diferencia
     del Resumen, que habla del dinero de los presupuestos vivos, esto pregunta
     qué pasó, y una compra del viaje que ya terminó sigue habiendo pasado.
   - Cada gasto cuenta UNA vez, con lo que salió del bolsillo (`gasto.monto`),
     aunque esté en dos presupuestos. Es la misma regla que el Resumen.
   - El total va en la moneda de casa, convertido compra a compra con el tipo
     que lleva cada una, nunca el total al final (ver NOTAS §5.2).

   Igual que la tarjeta de «Gastos» de la ficha, la pantalla se construye UNA
   vez y luego sólo se repinta la lista: si cada letra pasara por
   `App.render()`, el campo sería un elemento nuevo, perdería el foco y en el
   móvil se cerraría el teclado.
--------------------------------------------------------------------------- */

(function (global) {
  'use strict';

  const el = D.el;
  const RANGOS = [30, 60, 90];

  /* Lo escrito y el rango sobreviven mientras la app esté abierta: se abre un
     gasto para corregirlo, se vuelve, y la búsqueda sigue ahí. No se guarda en
     el teléfono; al cerrar la app se empieza de cero, que es lo esperable. */
  const estado = { texto: '', dias: 30, modo: 'buscar' };

  function monedaBase() { return Store.ajustes().monedaPorDefecto || 'CRC'; }

  /* Los gastos de los últimos `dias` días, hoy incluido: «30 días» es hoy y
     los 29 anteriores, igual que «Últimos 7 días» en el Resumen. Lo apuntado
     con fecha futura se deja fuera: no ha pasado todavía. */
  function gastosDelRango(dias) {
    const hasta = D.hoy();
    const desde = D.sumarDias(hasta, -(dias - 1));
    return {
      desde: desde,
      hasta: hasta,
      lista: Store.gastos()
        .filter((g) => g.fecha >= desde && g.fecha <= hasta)
        .sort(Store.porFechaYHora)
    };
  }

  function view() {
    const base = monedaBase();
    const h = Views.helpers;

    const campo = el('input.busca-campo', {
      type: 'text',
      value: estado.texto,
      placeholder: 'Buscar comercio, nota o categoría',
      autocomplete: 'off',
      spellcheck: 'false',
      enterkeyhint: 'search',
      'aria-label': 'Buscar gastos',
      oninput: () => { estado.texto = campo.value; pintar(); }
    });

    const borrar = el('button.busca-x', {
      type: 'button', 'aria-label': 'Borrar la búsqueda', text: '✕',
      onclick: () => { campo.value = ''; estado.texto = ''; campo.focus(); pintar(); }
    });

    /* Los botones del rango se marcan a mano en vez de redibujar: tocar uno no
       debe borrar lo escrito ni mover la pantalla. */
    const botones = RANGOS.map((n) => el('button.seg-btn', {
      type: 'button',
      text: n + ' días',
      onclick: () => { estado.dias = n; pintar(); }
    }));

    const buscador = el('div.buscador', [campo, borrar]);

    // Buscar lo que dice algo, o enseñarlo todo menos eso. La regla vive en
    // `Views.helpers.filtrarPorTexto`, la misma que usa la ficha.
    const selector = h.selectorDeModo(campo, buscador, (m) => { estado.modo = m; pintar(); });
    selector.marcar(estado.modo);

    const resumen = el('p.busqueda-total');
    const nota = el('p.hint');
    const cajaLista = el('div');

    function pintar() {
      botones.forEach((b, i) => b.classList.toggle('is-active', RANGOS[i] === estado.dias));

      const escrito = estado.texto.trim();
      const rango = gastosDelRango(estado.dias);
      const vistos = h.filtrarPorTexto(rango.lista, escrito, estado.modo);
      const excluyendo = !!escrito && estado.modo === 'excluir';

      borrar.hidden = !escrito;

      const total = D.redondear(vistos.reduce((s, g) => s + Store.montoEnMonedaDe(g, base), 0), base);
      resumen.textContent = vistos.length
        ? vistos.length + (vistos.length === 1 ? ' gasto' : ' gastos') + ' · ' + D.dinero(total, base)
        : '';
      resumen.hidden = !vistos.length;

      /* Si alguna compra va en otra moneda, el total ya está pasado y hay que
         decir cómo: si no, la suma de lo que se ve en la lista no cuadra con
         el número de arriba y parece un fallo. */
      const otraMoneda = vistos.some((g) => g.moneda !== base);

      /* Excluyendo, se dice cuánto se ha quitado y cuánto era. Es la mitad de
         la respuesta —«todo menos Amazon» casi siempre va con «¿y Amazon
         cuánto era?»— y además deja claro que el total no es el del rango
         entero. */
      let quitado = '';
      if (excluyendo) {
        const fuera = rango.lista.length - vistos.length;
        const totalFuera = D.redondear(rango.lista.reduce((s, g) => s + Store.montoEnMonedaDe(g, base), 0), base) - total;
        quitado = fuera
          ? 'Sin ' + (fuera === 1 ? 'el gasto que dice ' : 'los ' + fuera + ' que dicen ') +
            h.palabrasConO(escrito) + ' (' + D.dinero(D.redondear(totalFuera, base), base) + '). '
          : 'Ningún gasto dice ' + h.palabrasConO(escrito) + ': no se ha quitado nada. ';
      }

      nota.textContent = quitado + 'Del ' + D.fechaMedia(rango.desde) + ' a hoy' +
        (otraMoneda ? '. Lo que no está en ' + (base === 'USD' ? 'dólares' : 'colones') +
          ' se pasa con el tipo de cambio de cada compra.' : '.');

      let nada = 'No hay gastos apuntados en los últimos ' + estado.dias + ' días.';
      if (escrito && rango.lista.length) {
        nada = excluyendo
          ? 'Todos los gastos de los últimos ' + estado.dias + ' días dicen ' + h.palabrasConO(escrito) + '.'
          : 'Ningún gasto de los últimos ' + estado.dias + ' días dice «' + escrito + '».';
      }

      D.clear(cajaLista);
      cajaLista.appendChild(vistos.length
        ? lista(vistos, base, !!escrito)
        : el('p.muted', { text: nada }));
    }

    const vista = el('div', [
      h.volver('#/resumen', 'Resumen'),
      h.header('Buscar gastos', 'En todos tus presupuestos, también los cerrados'),

      el('section.card', [
        selector,
        buscador,
        el('div.seg', botones),
        resumen,
        nota
      ]),

      el('section.card', [cajaLista])
    ]);

    pintar();

    /* Se entra aquí para escribir: con el campo vacío, el teclado ya abierto.
       Con algo escrito no, porque lo normal es que se vuelva de corregir un
       gasto y se quiera seguir mirando la lista, no tapada por el teclado. */
    if (!estado.texto) setTimeout(() => campo.focus(), 0);

    return vista;
  }

  /* Agrupados por día, como en todas las listas de la app. Sin buscar, cada
     día lleva su total; buscando no, porque ese número se leería como el total
     del día y sólo es lo que coincide (lo mismo que `sinTotales` en la ficha). */
  function lista(gastos, base, buscando) {
    const grupos = [];
    gastos.forEach((g) => {
      const ultimo = grupos[grupos.length - 1];
      if (ultimo && ultimo.fecha === g.fecha) ultimo.items.push(g);
      else grupos.push({ fecha: g.fecha, items: [g] });
    });

    return el('div.day-groups', grupos.map((grupo) => {
      const totalDia = D.redondear(grupo.items.reduce((s, g) => s + Store.montoEnMonedaDe(g, base), 0), base);
      return el('div.day-group', [
        el('div.day-head', [
          el('span', { text: Views.helpers.etiquetaDeDia(grupo.fecha) }),
          buscando ? null : el('span', { text: D.dinero(totalDia, base) })
        ]),
        el('ul.gasto-list', grupo.items.map((g) => fila(g, base)))
      ]);
    }));
  }

  /* Aquí no hay un presupuesto que mande, así que el importe es lo que se
     pagó, en su moneda. Debajo, sólo si es otra, lo que vale en la de casa: es
     lo que se ha sumado arriba.

     La fila dice en qué presupuesto está, porque esta lista los mezcla todos.
     El enlace lleva `/buscar` detrás para que, al guardar o cancelar, se
     vuelva aquí y no a la ficha del presupuesto. */
  function fila(g, base) {
    const cat = Store.categoria(g.categoria);
    const dentro = Store.presupuestosDe(g).map((id) => Store.presupuesto(id)).filter(Boolean);
    const donde = dentro.length
      ? dentro[0].nombre + (dentro.length > 1 ? ' +' + (dentro.length - 1) : '')
      : 'sin presupuesto';
    const pagado = D.dinero(g.monto, g.moneda);
    const enCasa = D.dinero(Store.montoEnMonedaDe(g, base), base);

    return el('li', [
      el('a.gasto-row', { href: '#/gasto/' + g.id + '/buscar' }, [
        el('span.gasto-emoji', { style: { background: cat.color + '22' }, text: cat.emoji }),
        el('div.gasto-main', [
          el('span.gasto-name', { text: g.comercio || cat.nombre }),
          // El mismo orden que en la ficha: hora, nota, categoría. Aquí se
          // añade el presupuesto al final.
          el('span.gasto-meta', {
            text: (g.hora ? g.hora + ' · ' : '') + (g.nota ? g.nota + ' · ' : '') +
              cat.nombre + ' · ' + donde
          })
        ]),
        el('div.gasto-amount', [
          el('span.gasto-v', { text: pagado }),
          g.moneda !== base ? el('span.gasto-conv', { text: '≈ ' + enCasa }) : null
        ])
      ])
    ]);
  }

  global.Buscar = { view };

})(window);
