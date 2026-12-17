/* ---------------------------------------------------------------------------
   buscar.js — Buscar gastos en los últimos 30, 60 o 90 días.

   El buscador de la ficha de un presupuesto mira sólo el periodo abierto. Éste
   contesta otra pregunta: «¿cuánto llevo en Amazon en los últimos tres
   meses?», del presupuesto que sea o de uno concreto. Por eso:

   - Con «Todos», mira TODOS los gastos, también los de presupuestos cerrados.
     A diferencia del Resumen, que habla del dinero de los presupuestos vivos,
     esto pregunta qué pasó, y una compra del viaje que ya terminó sigue
     habiendo pasado.
   - Con «Todos», cada gasto cuenta UNA vez, con lo que salió del bolsillo
     (`gasto.monto`), aunque esté en dos presupuestos. Es la misma regla que el
     Resumen.
   - Con UN presupuesto elegido, cada gasto cuenta lo que le quita a ESE
     presupuesto (su asignación). Un gasto repartido —₡20.000 a la casa y
     ₡30.000 al viaje— cuenta ₡30.000 en el viaje: es lo que hay en el viaje, y
     es el mismo número que enseña su ficha.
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

  /* Lo escrito, el rango, el modo y el presupuesto sobreviven mientras la app
     esté abierta: se abre un gasto para corregirlo, se vuelve, y la búsqueda
     sigue ahí. No se guarda en el teléfono; al cerrar la app se empieza de
     cero, que es lo esperable. `presupuesto` vacío es «Todos». */
  const estado = { texto: '', dias: 30, modo: 'buscar', presupuesto: '' };

  function monedaBase() { return Store.ajustes().monedaPorDefecto || 'CRC'; }

  /* Los gastos de los últimos `dias` días, hoy incluido: «30 días» es hoy y
     los 29 anteriores, igual que «Últimos 7 días» en el Resumen. Lo apuntado
     con fecha futura se deja fuera: no ha pasado todavía. Con un presupuesto
     elegido, sólo los que están en él. */
  function gastosDelRango(dias, preId) {
    const hasta = D.hoy();
    const desde = D.sumarDias(hasta, -(dias - 1));
    return {
      desde: desde,
      hasta: hasta,
      lista: Store.gastos()
        .filter((g) => g.fecha >= desde && g.fecha <= hasta)
        .filter((g) => !preId || Store.presupuestosDe(g).indexOf(preId) >= 0)
        .sort(Store.porFechaYHora)
    };
  }

  /* Lo que cuenta un gasto, en la moneda de casa: entero con «Todos», o su
     parte del presupuesto elegido. Es el único sitio donde se decide, y lo
     usan el total, lo quitado al excluir y el total de cada día. */
  function importeDe(g, preId, base) {
    return preId ? Store.montoAsignadoEn(g, preId, base) : Store.montoEnMonedaDe(g, base);
  }

  function sumar(lista, preId, base) {
    return D.redondear(lista.reduce((s, g) => s + importeDe(g, preId, base), 0), base);
  }

  /* Un gasto repartido es el que, en el presupuesto elegido, cuenta menos de
     lo que se pagó. */
  function esRepartido(g, preId) {
    return !!preId && Math.abs(Store.montoAsignadoEn(g, preId, g.moneda) - g.monto) > 0.005;
  }

  /* El menú de presupuestos: «Todos» arriba, luego los activos y, aparte, los
     cerrados. Un `<select>` de los de siempre, y no una lista propia: en
     Android se abre como una ventanita de elegir que se maneja bien con el
     dedo, que no es el caso del `<datalist>` (§9). */
  function menuDePresupuestos(alCambiar) {
    const opcion = (p) => el('option', { value: p.id, text: (p.emoji ? p.emoji + ' ' : '') + p.nombre });
    const activos = Store.presupuestos();
    const cerrados = Store.presupuestosCerrados();

    const menu = el('select.busca-pre', {
      'aria-label': 'Presupuesto donde buscar',
      onchange: () => alCambiar(menu.value)
    }, [
      el('option', { value: '', text: 'Todos los presupuestos' }),
      activos.map(opcion),
      cerrados.length ? el('optgroup', { label: 'Cerrados' }, cerrados.map(opcion)) : null
    ]);
    return menu;
  }

  function view() {
    const base = monedaBase();
    const h = Views.helpers;

    // Si el presupuesto que estaba elegido se borró, se vuelve a «Todos».
    if (estado.presupuesto && !Store.presupuesto(estado.presupuesto)) estado.presupuesto = '';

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

    // Tampoco el menú redibuja la pantalla: sólo la lista.
    const menu = menuDePresupuestos((id) => { estado.presupuesto = id; pintar(); });
    menu.value = estado.presupuesto;

    const resumen = el('p.busqueda-total');
    const nota = el('p.hint');
    const cajaLista = el('div');

    /* Lo que se está enseñando ahora mismo, tal cual, para exportarlo. Lo
       rellena `pintar`, así que el CSV es siempre lo que hay en pantalla: con
       los filtros puestos, o todo si no hay ninguno. */
    let enPantalla = null;

    /* El botón dice cuántos gastos se van a llevar: así no hay que adivinar si
       exporta lo filtrado o todo. */
    const exportar = el('button.btn.btn-small.btn-exportar', {
      type: 'button',
      onclick: () => {
        if (!enPantalla || !enPantalla.vistos.length) return;
        descargarCSV(enPantalla);
        // En el móvil, Chrome ya avisa abajo de la descarga; esto confirma
        // que el toque llegó, sin tapar nada.
        exportar.textContent = '✓ Descargado';
        setTimeout(() => { if (enPantalla) exportar.textContent = textoDeExportar(enPantalla.vistos.length); }, 2000);
      }
    });

    function pintar() {
      botones.forEach((b, i) => b.classList.toggle('is-active', RANGOS[i] === estado.dias));
      // Con uno elegido, el menú se marca igual que los botones: se ve desde
      // lejos que la lista no es de todos.
      menu.classList.toggle('is-elegido', !!estado.presupuesto);

      const preId = estado.presupuesto;
      const pre = preId ? Store.presupuesto(preId) : null;
      const escrito = estado.texto.trim();
      const rango = gastosDelRango(estado.dias, preId);
      const vistos = h.filtrarPorTexto(rango.lista, escrito, estado.modo);
      const excluyendo = !!escrito && estado.modo === 'excluir';

      borrar.hidden = !escrito;

      const total = sumar(vistos, preId, base);
      resumen.textContent = vistos.length
        ? vistos.length + (vistos.length === 1 ? ' gasto' : ' gastos') + ' · ' + D.dinero(total, base)
        : '';
      resumen.hidden = !vistos.length;

      /* Excluyendo, se dice cuánto se ha quitado y cuánto era. Es la mitad de
         la respuesta —«todo menos Amazon» casi siempre va con «¿y Amazon
         cuánto era?»— y además deja claro que el total no es el del rango
         entero. */
      const frases = [];
      if (excluyendo) {
        const fuera = rango.lista.length - vistos.length;
        const totalFuera = D.redondear(sumar(rango.lista, preId, base) - total, base);
        frases.push(fuera
          ? 'Sin ' + (fuera === 1 ? 'el gasto que dice ' : 'los ' + fuera + ' que dicen ') +
            h.palabrasConO(escrito) + ' (' + D.dinero(totalFuera, base) + ').'
          : 'Ningún gasto dice ' + h.palabrasConO(escrito) + ': no se ha quitado nada.');
      }

      frases.push('Del ' + D.fechaMedia(rango.desde) + ' a hoy' +
        (pre ? ', solo en «' + pre.nombre + '».' : ', en todos los presupuestos.'));

      /* Con un presupuesto elegido, un gasto repartido cuenta sólo su parte, y
         hay que decirlo: si no, la fila enseña ₡50.000 y el total sube ₡30.000. */
      const repartidos = vistos.filter((g) => esRepartido(g, preId)).length;
      if (repartidos) {
        frases.push(repartidos === 1
          ? 'Hay un gasto repartido: cuenta solo su parte de este presupuesto.'
          : 'Hay ' + repartidos + ' gastos repartidos: cuentan solo su parte de este presupuesto.');
      }

      /* Si alguna compra va en otra moneda, el total ya está pasado y hay que
         decir cómo: si no, la suma de lo que se ve en la lista no cuadra con
         el número de arriba y parece un fallo. */
      if (vistos.some((g) => g.moneda !== base)) {
        frases.push('Lo que no está en ' + (base === 'USD' ? 'dólares' : 'colones') +
          ' se pasa con el tipo de cambio de cada compra.');
      }
      nota.textContent = frases.join(' ');

      const dondeTexto = pre ? ' en «' + pre.nombre + '»' : '';
      let nada = 'No hay gastos apuntados' + dondeTexto + ' en los últimos ' + estado.dias + ' días.';
      if (escrito && rango.lista.length) {
        nada = excluyendo
          ? 'Todos los gastos' + dondeTexto + ' de los últimos ' + estado.dias + ' días dicen ' + h.palabrasConO(escrito) + '.'
          : 'Ningún gasto' + dondeTexto + ' de los últimos ' + estado.dias + ' días dice «' + escrito + '».';
      }

      D.clear(cajaLista);
      cajaLista.appendChild(vistos.length
        ? lista(vistos, base, preId, !!escrito)
        : el('p.muted', { text: nada }));

      enPantalla = { vistos: vistos, pre: pre, base: base, dias: estado.dias, escrito: escrito, excluyendo: excluyendo };
      exportar.hidden = !vistos.length;
      exportar.textContent = textoDeExportar(vistos.length);
    }

    const vista = el('div', [
      h.volver('#/resumen', 'Resumen'),
      h.header('Buscar gastos'),

      el('section.card', [
        menu,
        selector,
        buscador,
        el('div.seg', botones),
        resumen,
        nota,
        exportar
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
  function lista(gastos, base, preId, buscando) {
    const grupos = [];
    gastos.forEach((g) => {
      const ultimo = grupos[grupos.length - 1];
      if (ultimo && ultimo.fecha === g.fecha) ultimo.items.push(g);
      else grupos.push({ fecha: g.fecha, items: [g] });
    });

    return el('div.day-groups', grupos.map((grupo) => el('div.day-group', [
      el('div.day-head', [
        el('span', { text: Views.helpers.etiquetaDeDia(grupo.fecha) }),
        buscando ? null : el('span', { text: D.dinero(sumar(grupo.items, preId, base), base) })
      ]),
      el('ul.gasto-list', grupo.items.map((g) => fila(g, base, preId)))
    ])));
  }

  /* El importe grande es lo que cuenta aquí, en la moneda del gasto: lo que se
     pagó con «Todos», o su parte del presupuesto elegido. Debajo, una sola
     línea pequeña, la que más explica: «de ₡50.000» si es un gasto repartido
     (el número grande no es lo que se pagó), o «≈ ₡…» si va en otra moneda
     (es lo que se ha sumado arriba).

     La fila dice en qué presupuesto está, porque con «Todos» la lista los
     mezcla. Con uno elegido eso sobra; sólo se dice si además está en otros.
     El enlace lleva `/buscar` detrás para que, al guardar o cancelar, se
     vuelva aquí y no a la ficha del presupuesto. */
  function fila(g, base, preId) {
    const cat = Store.categoria(g.categoria);
    const dentro = Store.presupuestosDe(g).map((id) => Store.presupuesto(id)).filter(Boolean);
    let donde;
    if (preId) {
      const otros = dentro.filter((p) => p.id !== preId);
      donde = otros.length
        ? 'también en ' + otros[0].nombre + (otros.length > 1 ? ' +' + (otros.length - 1) : '')
        : '';
    } else {
      donde = dentro.length
        ? dentro[0].nombre + (dentro.length > 1 ? ' +' + (dentro.length - 1) : '')
        : (Store.esSoloTarjeta(g) ? 'solo tarjeta' : 'sin presupuesto');
    }

    const cuenta = preId ? Store.montoAsignadoEn(g, preId, g.moneda) : g.monto;
    let debajo = null;
    if (esRepartido(g, preId)) debajo = 'de ' + D.dinero(g.monto, g.moneda);
    else if (g.moneda !== base) debajo = '≈ ' + D.dinero(importeDe(g, preId, base), base);

    return el('li', [
      el('a.gasto-row', { href: '#/gasto/' + g.id + '/buscar' }, [
        el('span.gasto-emoji', { style: { background: cat.color + '22' }, text: cat.emoji }),
        el('div.gasto-main', [
          el('span.gasto-name', { text: g.comercio || cat.nombre }),
          // El mismo orden que en la ficha: hora, nota, categoría. Aquí se
          // añade el presupuesto al final.
          el('span.gasto-meta', {
            text: (g.hora ? g.hora + ' · ' : '') + (g.nota ? g.nota + ' · ' : '') +
              cat.nombre + (donde ? ' · ' + donde : '')
          })
        ]),
        el('div.gasto-amount', [
          el('span.gasto-v', { text: D.dinero(cuenta, g.moneda) }),
          debajo ? el('span.gasto-conv', { text: debajo }) : null
        ])
      ])
    ]);
  }

  /* ---------- exportar a CSV -----------------------------------------------

     Se exporta exactamente lo que se ve: el mismo presupuesto, rango, texto y
     modo. Cada fila es un gasto, en el mismo orden que la lista.

     Pensado para abrirlo con Excel en español sin tocar nada:

     - Separador `;` y decimales con coma (`1234,50`). Es lo que espera un Excel
       en español; con comas, todo saldría metido en la primera columna.
     - Los números van sin separador de miles, para que Excel los lea como
       números y se puedan sumar.
     - Lleva la marca BOM delante, o Excel lee las tildes y la ₡ como basura.
     - Las fechas en `aaaa-mm-dd`, que Excel reconoce y ordena bien.

     La última columna, «Importe en CRC», es lo que se ha sumado arriba: su
     suma da el total de la pantalla. Con un presupuesto elegido, «Importe» es
     la parte de ese presupuesto y se añade «Pagado en total», para que un
     gasto repartido no parezca mal copiado.

     No se añade una fila de total al final: estorba al ordenar, filtrar o
     hacer una tabla dinámica, y sumar una columna en Excel es un toque. */
  function textoDeExportar(n) {
    return '⬇ Exportar ' + (n === 1 ? 'este gasto' : 'estos ' + n + ' gastos') + ' a CSV';
  }

  function aCSV(datos) {
    const preId = datos.pre ? datos.pre.id : '';
    const base = datos.base;

    /* Un texto que empiece por = + - @ Excel lo intenta ejecutar como una
       fórmula. Los comercios llegan de los correos del banco, así que se
       neutralizan con un apóstrofo delante, que Excel no enseña. */
    const texto = (v) => {
      let s = String(v == null ? '' : v);
      if (/^[=+\-@]/.test(s)) s = "'" + s;
      return /[";\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const numero = (n) => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2).replace('.', ',');

    const cabecera = ['Fecha', 'Hora', 'Comercio', 'Categoría', 'Nota', 'Presupuestos', 'Importe', 'Moneda']
      .concat(preId ? ['Pagado en total'] : [])
      .concat(['Tipo de cambio', 'Importe en ' + base]);

    const filas = datos.vistos.map((g) => {
      const nombres = Store.presupuestosDe(g).map((id) => Store.presupuesto(id))
        .filter(Boolean).map((p) => p.nombre).join(' + ') || (Store.esSoloTarjeta(g) ? 'Solo tarjeta' : '');
      const cuenta = preId ? Store.montoAsignadoEn(g, preId, g.moneda) : g.monto;
      return [
        g.fecha,
        g.hora || '',
        texto(g.comercio),
        texto(Store.categoria(g.categoria).nombre),
        texto(g.nota),
        texto(nombres),
        numero(cuenta),
        g.moneda
      ]
        .concat(preId ? [numero(g.monto)] : [])
        .concat([
          // El tipo de cambio sólo dice algo cuando hubo que convertir.
          g.moneda !== base ? numero(g.tipoCambio) : '',
          numero(importeDe(g, preId, base))
        ]).join(';');
    });

    return '﻿' + [cabecera.map(texto).join(';')].concat(filas).join('\r\n') + '\r\n';
  }

  /* El nombre del archivo dice qué hay dentro, para que una semana después se
     sepa sin abrirlo: gastos_quincena_30-dias_sin-amazon_2026-12-17.csv */
  function nombreDelArchivo(datos) {
    const limpio = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
    const partes = ['gastos', datos.pre ? (limpio(datos.pre.nombre) || 'presupuesto') : 'todos', datos.dias + '-dias'];
    if (datos.escrito) partes.push((datos.excluyendo ? 'sin-' : '') + (limpio(datos.escrito) || 'busqueda'));
    partes.push(D.hoy());
    return partes.join('_') + '.csv';
  }

  // El mismo camino que «Descargar copia» en Ajustes, que ya funciona en el móvil.
  function descargarCSV(datos) {
    const blob = new Blob([aCSV(datos)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nombreDelArchivo(datos);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  global.Buscar = { view };

})(window);
