/* ---------------------------------------------------------------------------
   dashboard.js — La pantalla de Resumen, que es por donde se entra.

   Aquí se mezclan presupuestos que pueden estar en monedas distintas, así que
   todo se pasa a la moneda por defecto (los colones) para poder sumarlo. Cada
   gasto se convierte con el tipo de cambio que se guardó con él; sólo los que
   no tienen ninguno usan el tipo de cambio de hoy.
--------------------------------------------------------------------------- */

(function (global) {
  'use strict';

  const el = D.el;

  function monedaBase() { return Store.ajustes().monedaPorDefecto || 'CRC'; }

  function enBase(gasto) {
    return Store.montoEnMonedaDe(gasto, monedaBase());
  }

  /* El Resumen cuenta TODAS las compras, estén en el presupuesto que estén.

     Hasta v40 contaba sólo las de presupuestos activos, para que las baldosas
     cuadraran con la lista de presupuestos de abajo. El usuario lo quiso al
     revés: el Resumen habla de lo que se compró, y lo de cada presupuesto se
     mira en su tarjeta («Tus presupuestos», que se queda). Así una compra de
     un viaje ya cerrado o una «solo tarjeta» cuentan igual que las demás.

     «Compras» son los gastos apuntados. Los apuntes de «Gastos fijos» y «Otros
     gastos» de cada periodo no son compras (§ cajas) y no entran aquí, igual
     que no entraban antes. */
  function compras() {
    return Store.gastos();
  }

  function sumaEntre(desde, hasta) {
    const base = monedaBase();
    const total = compras()
      .filter((g) => g.fecha >= desde && g.fecha <= hasta)
      .reduce((s, g) => s + enBase(g), 0);
    return D.redondear(total, base);
  }

  function view() {
    const base = monedaBase();
    const lista = Store.presupuestos();
    const hoy = D.hoy();
    const primeroDelMes = hoy.slice(0, 8) + '01';

    if (!lista.length) {
      return el('div', [
        Views.helpers.header('Resumen'),
        Views.helpers.vacio('Empieza creando un presupuesto',
          'Puede ser la quincena del salario, un viaje o cualquier bolsa de dinero con un tope. Los gastos se van descontando de ahí.',
          el('a.btn.btn-primary', { href: '#/presupuesto-nuevo', text: 'Crear un presupuesto' }))
      ]);
    }

    const hoyTotal = sumaEntre(hoy, hoy);
    const mesTotal = sumaEntre(primeroDelMes, hoy);
    const semanaTotal = sumaEntre(D.sumarDias(hoy, -6), hoy);
    const comprasDelMes = compras().filter((g) => g.fecha >= primeroDelMes && g.fecha <= hoy).length;

    return el('div', [
      Views.helpers.header('Resumen', D.fechaLarga(hoy),
        el('a.btn.btn-small', { href: '#/buscar', text: '🔍 Buscar' })),

      avisoDeBandeja(),
      avisoDeCorreoParado(),

      el('div.tiles', [
        baldosa('Hoy', D.dinero(hoyTotal, base)),
        baldosa('Últimos 7 días', D.dinero(semanaTotal, base)),
        baldosa('Este mes', D.dinero(mesTotal, base)),
        // Era el número de presupuestos; con el Resumen hablando de compras,
        // cuántas van este mes dice más.
        baldosa('Compras este mes', String(comprasDelMes))
      ]),

      el('a.btn.btn-primary.btn-block', { href: '#/nuevo', text: '+ Apuntar un gasto' }),

      el('section.card', [
        el('h2.card-title', { text: 'Gasto de los últimos 14 días' }),
        Charts.panelDiario({ dias: ultimosDias(14), moneda: base })
      ]),

      el('section.card', [
        el('h2.card-title', { text: 'Tus presupuestos' }),
        el('ul.pre-list', lista.map(tarjeta))
      ]),

      ultimosGastos()
    ]);
  }

  /* Si hay compras detectadas en el correo esperando, lo primero que se ve al
     abrir la app es eso. Un aviso escondido en Ajustes no lo vería nadie. */
  function avisoDeBandeja() {
    const n = Store.pendientes().length;
    if (!n) return null;
    return el('a.aviso-bandeja', { href: '#/bandeja' }, [
      el('span.aviso-num', { text: String(n) }),
      el('div.aviso-texto', [
        // El número lo lleva la chapa de al lado; repetirlo aquí sobra.
        el('strong', { text: n === 1 ? 'Una compra detectada en el correo' : 'Compras detectadas en el correo' }),
        el('span', { text: 'Toca para revisarlas y apuntarlas' })
      ]),
      el('span.aviso-flecha', { text: '›' })
    ]);
  }

  /* Si la revisión del correo lleva fallando, hay que decirlo AQUÍ.

     Este fue el fallo de verdad, y no es de los que rompen nada: el aviso
     existía, pero solo dentro de la bandeja, que es justo la pantalla a la que
     nadie entra cuando no aparece nada nuevo. Desde el Resumen —donde se está
     todo el día— «Google ya no me deja leer el correo» y «hoy no has comprado
     nada» se veían exactamente igual: en silencio.

     Una app que deja de funcionar tiene que decirlo en la pantalla que se mira,
     no en la que habría que abrir para descubrirlo. */
  function avisoDeCorreoParado() {
    const g = Store.gmail();
    if (!g.clientId || !g.autorizado || !g.ultimoFallo) return null;

    return el('a.aviso-bandeja.is-error', { href: '#/bandeja' }, [
      el('span.aviso-num.is-error', { text: '!' }),
      el('div.aviso-texto', [
        el('strong', { text: 'No se está leyendo el correo' }),
        el('span', { text: g.ultimoFallo })
      ]),
      el('span.aviso-flecha', { text: '›' })
    ]);
  }

  function baldosa(etiqueta, valor) {
    return el('div.tile', [
      el('span.tile-v', { text: valor }),
      el('span.tile-l', { text: etiqueta })
    ]);
  }

  function ultimosDias(n) {
    const base = monedaBase();
    const mapa = {};
    const cuantos = {};
    compras().forEach((g) => {
      mapa[g.fecha] = (mapa[g.fecha] || 0) + enBase(g);
      cuantos[g.fecha] = (cuantos[g.fecha] || 0) + 1;
    });
    const dias = [];
    for (let i = n - 1; i >= 0; i--) {
      const f = D.sumarDias(D.hoy(), -i);
      dias.push({ fecha: f, total: D.redondear(mapa[f] || 0, base), n: cuantos[f] || 0, acumulado: 0 });
    }
    return dias;
  }

  /* La misma tarjeta que en la pestaña de Presupuestos, para que no haya dos
     formas distintas de leer lo mismo. */
  function tarjeta(pre) {
    const r = Store.resumen(pre);
    return el('li', [
      el('a.pre-card', { href: '#/presupuesto/' + pre.id, style: { borderLeftColor: pre.color } }, [
        el('div.pre-head', [
          el('span.pre-emoji', { text: pre.emoji || '💰' }),
          el('div.pre-title', [
            el('h3', { text: pre.nombre }),
            el('span.pre-cycle', { text: r.ciclo ? r.ciclo.etiqueta : '' })
          ]),
          el('div.pre-avail', [
            el('span.pre-avail-v', {
              class: 'pre-avail-v' + (r.excedido ? ' is-over' : ''),
              text: D.dinero(r.disponible, pre.moneda)
            }),
            el('span.pre-avail-l', { text: r.excedido ? 'de más' : 'disponible' })
          ])
        ]),
        Views.helpers.barraDeResumen(r),
        el('div.pre-foot', [
          el('span', {
            // Los mismos dos números que dentro del presupuesto: si la tarjeta
            // dijera el promedio de siempre y al entrar apareciera otro, no se
            // entendería cuál de los dos es el bueno.
            text: r.porDiaResto
              ? (r.quedaHoy < 0 ? 'Hoy ya sin margen' : 'Hoy ' + D.dinero(r.quedaHoy, pre.moneda)) +
                ' · ' + D.dinero(r.porDiaResto, pre.moneda) + ' al día'
              : (r.diasRestantes !== null && r.diasRestantes > 0 && r.porDia
                ? D.dinero(r.porDia, pre.moneda) + ' al día durante ' + r.diasRestantes + ' días'
                : Views.helpers.pieDeTarjeta(r, pre))
          }),
          el('span', { text: r.consumido + ' %' })
        ]),
        Views.helpers.chapaDeTopes(pre, r.ciclo)
      ])
    ]);
  }

  /* Con qué tarjeta se pagó, por su nombre y sin dígitos (lo pidió así):
     «Visa Oro», o «Visa Oro (Ana)» si fue con una adicional. Una tarjeta que
     no está registrada se nombra por su banco, que es lo único que se sabe.
     Las compras apuntadas a mano no llevan tarjeta: nada. */
  function nombreDeTarjeta(g) {
    const pagada = Store.tarjetaDeGasto(g);
    if (!pagada) return '';
    const quien = Store.identificarTarjeta(pagada.banco, pagada.ultimos4);
    if (!quien) return pagada.banco;
    const nombre = quien.tarjeta.nombre || quien.tarjeta.banco;
    return quien.adicional ? nombre + ' (' + (quien.adicional.nombre || 'adicional') + ')' : nombre;
  }

  /* Las últimas compras, sean del presupuesto que sean. Cada fila dice cuándo
     (día y hora) y con qué tarjeta; de qué presupuesto salió se ve al abrirla. */
  function ultimosGastos() {
    const lista = compras()
      .slice()
      // El mismo orden que dentro del presupuesto, y desde el mismo sitio: dos
      // listas de lo mismo ordenadas distinto se leen como un fallo.
      .sort(Store.porFechaYHora)
      .slice(0, 12);

    if (!lista.length) return null;

    return el('section.card', [
      el('h2.card-title', { text: 'Últimos gastos' }),
      el('ul.gasto-list', lista.map((g) => {
        const cat = Store.categoria(g.categoria);
        const meta = [D.fechaCorta(g.fecha), g.hora, nombreDeTarjeta(g)].filter(Boolean).join(' · ');
        return el('li', [
          el('a.gasto-row', { href: '#/gasto/' + g.id }, [
            el('span.gasto-emoji', { style: { background: cat.color + '22' }, text: cat.emoji }),
            el('div.gasto-main', [
              el('span.gasto-name', { text: g.comercio || cat.nombre }),
              el('span.gasto-meta', { text: meta })
            ]),
            el('div.gasto-amount', [
              el('span.gasto-v', { text: D.dinero(g.monto, g.moneda) })
            ])
          ])
        ]);
      }))
    ]);
  }

  global.Dashboard = { view };

})(window);
