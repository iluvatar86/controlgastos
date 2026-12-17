/* ---------------------------------------------------------------------------
   gmail.js — Conexión con Gmail y bandeja de gastos detectados.

   Cómo funciona, en corto: se pide permiso de SOLO LECTURA sobre Gmail con el
   botón de siempre de Google, se buscan únicamente los correos de los bancos
   de la lista, se lee cada uno con bancos.js y lo que se reconoce cae en una
   bandeja. Nada entra en un presupuesto sin que se confirme a mano.

   Tres cosas que conviene saber y que no son fallos:

   1. **Esto solo mira el correo cuando la app está abierta.** Una app web no
      puede leer el buzón con la app cerrada; no hay forma de hacerlo sin poner
      un servidor por medio. No se pierde ningún gasto: cada revisión mira los
      últimos 30 días y descarta lo que ya se decidió.
   2. **El permiso de Google caduca al cabo de una hora.** Mientras la sesión
      de Google siga abierta en el navegador se renueva sola y sin preguntar
      nada. Si no, hay que volver a pulsar Conectar.
   3. **El Client ID no es una contraseña.** Va a la vista en la app a
      propósito: es como se identifican las aplicaciones web ante Google. Lo
      que protege la cuenta es que Google solo acepta ese identificador desde
      la dirección web que se autorizó al crearlo.
--------------------------------------------------------------------------- */

(function (global) {
  'use strict';

  const el = D.el;

  const PERMISO = 'https://www.googleapis.com/auth/gmail.readonly';
  const CONECTOR = 'https://accounts.google.com/gsi/client';
  const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
  const MAXIMO_CORREOS = 100;

  let token = null;
  let caduca = 0;
  let cargando = null;

  /* ---------- permiso de Google --------------------------------------------- */

  function cargarConector() {
    if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    if (cargando) return cargando;
    cargando = new Promise((cumplir, fallar) => {
      const s = document.createElement('script');
      s.src = CONECTOR;
      s.async = true;
      s.defer = true;
      s.onload = () => cumplir();
      s.onerror = () => {
        cargando = null;
        fallar(new Error('No se ha podido cargar el conector de Google. Comprueba que hay conexión a internet.'));
      };
      document.head.appendChild(s);
    });
    return cargando;
  }

  function hayPermiso() { return !!token && Date.now() < caduca - 60000; }

  /* Si Google no contesta ni que sí ni que no, hay que rendirse por nuestra
     cuenta. Sin esto la promesa se queda colgada para siempre, `revisando` se
     queda en cierto y el botón de revisar a mano se queda en «Revisando…» el
     resto de la sesión, sin forma de volver a intentarlo. */
  const ESPERA_MAXIMA = 90000;

  /* Un error que viene de Google, no de nuestra comprobación previa. Solo estos
     merecen que se reintente pidiendo el permiso entero. */
  function errorDeGoogle(mensaje) {
    const err = new Error(mensaje);
    err.deGoogle = true;
    return err;
  }

  /* modo 'silencioso' no enseña ninguna ventana: sirve cuando ya se dio el
     permiso alguna vez y solo hace falta renovarlo. */
  function pedirPermiso(modo) {
    if (hayPermiso()) return Promise.resolve(token);

    const clientId = (Store.gmail().clientId || '').trim();
    if (!clientId) {
      return Promise.reject(new Error(
        'Falta el identificador de Google. Se pone en Ajustes → Conectar con Gmail.'));
    }

    /* Si no tiene ni la forma, no vale la pena ir a Google: contestaría
       «Error 401: invalid_client» en una pantalla suya que no explica nada.
       Mejor decirlo aquí, donde está el campo que hay que corregir. */
    if (!/^\d+-[A-Za-z0-9_.-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
      return Promise.reject(new Error(
        'El identificador de Google no tiene la forma correcta: debe acabar en ' +
        '«.apps.googleusercontent.com». Revísalo en Ajustes; lo más probable es que ' +
        'se cortara al pegarlo.'));
    }

    return cargarConector().then(() => new Promise((cumplir, fallar) => {
      let cerrado = false;
      const acabar = (fn) => (valor) => { if (cerrado) return; cerrado = true; clearTimeout(reloj); fn(valor); };
      const reloj = setTimeout(() => {
        if (cerrado) return;
        cerrado = true;
        fallar(errorDeGoogle('Google no ha contestado. Vuelve a intentarlo.'));
      }, ESPERA_MAXIMA);

      const cliente = google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: PERMISO,
        prompt: modo === 'silencioso' ? '' : 'consent',
        callback: (respuesta) => {
          if (respuesta.error) { acabar(fallar)(errorDeGoogle(explicar(respuesta.error))); return; }
          token = respuesta.access_token;
          caduca = Date.now() + (Number(respuesta.expires_in) || 3600) * 1000;
          Store.setGmail({ autorizado: true });
          acabar(cumplir)(token);
        },
        error_callback: (err) => acabar(fallar)(errorDeGoogle(explicar(err && err.type)))
      });
      cliente.requestAccessToken();
    }));
  }

  function explicar(codigo) {
    const c = String(codigo || '');
    if (c === 'popup_closed' || c === 'popup_closed_by_user') return 'Se cerró la ventana de Google sin dar el permiso.';
    if (c === 'popup_failed_to_open') return 'El navegador ha bloqueado la ventana de Google. Vuelve a pulsar el botón.';
    if (c === 'access_denied') return 'Google no ha dado el permiso. Si la app está en modo de pruebas, tu cuenta tiene que estar en la lista de usuarios de prueba.';
    if (c === 'invalid_client') return 'Google no reconoce este identificador. Cópialo otra vez desde Google Cloud → Clients: suele ser que se cortó al pegarlo, o que se pegó el «Client secret» en su lugar.';
    /* Google pide volver a entrar. En una app en modo de pruebas esto pasa
       SOLO porque sí cada pocos días: el permiso que da Google a las apps sin
       publicar caduca, y entonces deja de poder renovarse a solas. No es que se
       haya roto nada; hay que volver a dar el permiso a mano una vez. */
    if (c === 'interaction_required' || c === 'login_required' || c === 'consent_required' ||
        c === 'invalid_grant') {
      return 'El permiso de Google ha caducado y hay que darlo otra vez. Pasa cada pocos días ' +
        'mientras la app esté en modo de pruebas en Google Cloud. Pulsa «Revisar el correo ahora» ' +
        'y acepta la ventana de Google.';
    }
    return 'Google no ha dado el permiso' + (c ? ' (' + c + ').' : '.');
  }

  function desconectar() {
    if (token && window.google && google.accounts && google.accounts.oauth2) {
      try { google.accounts.oauth2.revoke(token); } catch (err) { /* da igual */ }
    }
    token = null;
    caduca = 0;
    Store.setGmail({ autorizado: false });
  }

  /* ---------- hablar con Gmail ---------------------------------------------- */

  function api(camino) {
    return fetch(API + camino, { headers: { Authorization: 'Bearer ' + token } })
      .then((r) => {
        if (r.ok) return r.json();
        if (r.status === 401) {
          token = null;
          throw new Error('El permiso de Google ha caducado. Pulsa «Revisar el correo ahora» ' +
            'y acepta la ventana de Google.');
        }
        /* La razón de verdad viene en el CUERPO de la respuesta, no en el
           número. Un 403 a secas puede ser media docena de cosas que no se
           arreglan igual —una casilla sin marcar, una API apagada, o Google
           pidiendo que se espere—, así que hay que leerlo antes de decir nada.
           Si el cuerpo no se puede leer se sigue igualmente, con la razón vacía:
           quedarse sin mensaje por no poder leer el mensaje sería peor. */
        return r.json().catch(() => null).then((cuerpo) => {
          throw new Error(explicarFallo(r.status, razonDe(cuerpo)));
        });
      });
  }

  /* Google pone la razón en dos sitios distintos según la API y la época:
     `error.details[].reason` es el de ahora y `error.errors[].reason` el de
     siempre. Se miran los dos y vale el primero que aparezca. */
  function razonDe(cuerpo) {
    const e = cuerpo && cuerpo.error;
    if (!e) return '';
    const nuevas = (e.details || []).map((d) => d && d.reason).filter(Boolean);
    const viejas = (e.errors || []).map((d) => d && d.reason).filter(Boolean);
    return String(nuevas.concat(viejas)[0] || e.status || '');
  }

  /* Cada razón lleva a un sitio distinto, y ese es el motivo de todo esto: antes
     las seis decían «comprueba la API de Gmail y los usuarios de prueba», que en
     la mayoría de los casos manda a Google Cloud a mirar algo que está bien. */
  const FALLOS = {
    // La ventana de Google trae una casilla por permiso y hay que marcarla.
    // Darle a «Continuar» sin marcarla deja entrar, pero no leer.
    ACCESS_TOKEN_SCOPE_INSUFFICIENT:
      'Diste permiso para entrar, pero no para leer el correo: en la ventana de Google hay ' +
      'una casilla que se quedó sin marcar. Pulsa «Revisar el correo ahora» y, en la ventana ' +
      'de Google, marca la casilla de leer el correo antes de continuar.',
    insufficientPermissions: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT',

    SERVICE_DISABLED:
      'La API de Gmail está apagada en tu proyecto de Google Cloud. Se enciende una sola vez, ' +
      'en Google Cloud → APIs y servicios → Biblioteca → Gmail API → Habilitar.',
    accessNotConfigured: 'SERVICE_DISABLED',

    // Pasajero de verdad: no hay nada que tocar, solo esperar.
    RATE_LIMIT_EXCEEDED:
      'Google ha pedido esperar: se han hecho demasiadas peticiones seguidas. No hay nada roto ' +
      'y se arregla solo. Espera unos minutos y vuelve a pulsar «Revisar el correo ahora».',
    rateLimitExceeded: 'RATE_LIMIT_EXCEEDED',
    userRateLimitExceeded: 'RATE_LIMIT_EXCEEDED',

    dailyLimitExceeded:
      'Se ha agotado la cuota de Gmail de hoy. Se restablece mañana por su cuenta; no hay nada ' +
      'que arreglar.'
  };

  function explicarFallo(estado, razon) {
    let texto = FALLOS[razon];
    if (typeof texto === 'string' && FALLOS[texto]) texto = FALLOS[texto];  // los alias
    if (texto) return texto;

    const codigo = razon ? ' (' + razon + ')' : '';
    if (estado === 429) return FALLOS.RATE_LIMIT_EXCEEDED;
    if (estado >= 500) {
      return 'Gmail está teniendo problemas ahora mismo (error ' + estado +
        (razon ? ', ' + razon : '') + '). No es cosa de la app ni de tu cuenta. ' +
        'Prueba dentro de un rato.';
    }
    /* Un 403 que no sabemos nombrar se parece mucho más a algo pasajero que a
       una configuración rota: la configuración no se estropea sola de un día
       para otro, y de hecho la primera vez que pasó se arregló sin tocar nada.
       Así que primero «espera y reintenta», y lo de Google Cloud detrás. */
    if (estado === 403) {
      return 'Google ha rechazado la petición' + codigo + '. Suele ser pasajero: espera unos ' +
        'minutos y vuelve a pulsar «Revisar el correo ahora». Si sigue igual mañana, comprueba ' +
        'en Google Cloud que la API de Gmail está activada y que tu cuenta está en la lista de ' +
        'usuarios de prueba.';
    }
    return 'Gmail ha respondido con un error ' + estado + codigo + '.';
  }

  /* Gmail devuelve el texto en base64 con dos letras cambiadas (- y _ en vez
     de + y /) y a veces sin el relleno del final. Y hay que decodificarlo como
     UTF-8 o las tildes salen rotas. */
  function decodificar(dato) {
    let s = String(dato || '').replace(/-/g, '+').replace(/_/g, '/');
    s += '='.repeat((4 - s.length % 4) % 4);
    const binario = atob(s);
    const bytes = new Uint8Array(binario.length);
    for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }

  /* Un correo puede venir en varios trozos anidados. Se prefiere el HTML, que
     es donde estos bancos ponen la tabla con los datos. */
  function cuerpoDe(parte) {
    let html = '';
    let plano = '';
    (function recorrer(p) {
      if (!p) return;
      const tipo = String(p.mimeType || '').toLowerCase();
      if (p.body && p.body.data) {
        if (tipo === 'text/html' && !html) html = decodificar(p.body.data);
        else if (tipo === 'text/plain' && !plano) plano = decodificar(p.body.data);
      }
      (p.parts || []).forEach(recorrer);
    })(parte);
    return html ? { cuerpo: html, esHtml: true } : { cuerpo: plano, esHtml: false };
  }

  function cabecera(parte, nombre) {
    const lista = (parte && parte.headers) || [];
    const buscada = nombre.toLowerCase();
    for (let i = 0; i < lista.length; i++) {
      if (String(lista[i].name).toLowerCase() === buscada) return lista[i].value;
    }
    return '';
  }

  /* La fecha del propio correo, en horario de aquí. Solo se usa de respaldo,
     cuando el cuerpo no trae fecha. */
  function fechaDelCorreo(mensaje) {
    const ms = Number(mensaje.internalDate);
    if (!ms) return D.hoy();
    return D.aIso(new Date(ms));
  }

  /* ---------- hasta dónde mira cada revisión --------------------------------

     **La primera vez, 30 días. A partir de ahí, 7.**

     La primera revisión tiene que traerse un mes entero: es la que llena la app
     de golpe y no hay nada apuntado con qué comparar. Pero repetir ese mes en
     cada revisión no sirve de nada —lo de hace tres semanas ya se decidió— y
     cuesta cien peticiones y los datos del móvil cada vez.

     Siete días, y no «desde la última revisión» a secas, porque siete días es
     un colchón que aguanta lo que pasa de verdad: un fin de semana sin abrir la
     app, un correo que el banco entrega con retraso, un viaje corto. Volver a
     leer un correo ya visto no cuesta nada —la huella impide que se duplique—
     pero perderlo sí.

     Y si se ha estado más de una semana sin abrirla, se estira hasta la última
     revisión en vez de quedarse en siete: **el colchón es un mínimo, no un
     techo**. Un tope fijo ahí sería un agujero silencioso — el que vuelve de
     dos semanas de vacaciones perdería una semana de compras sin enterarse.

     `diasAtras` (Ajustes) es solo el primer import.
  --------------------------------------------------------------------------- */

  const DIAS_MINIMOS = 7;
  const SOLAPE_DIAS = 2;

  function ventanaDeRevision() {
    const g = Store.gmail();
    const primerImport = Number(g.diasAtras) || 30;
    if (!g.ultimaRevision) return { dias: primerImport, primera: true };

    const desde = new Date(g.ultimaRevision).getTime();
    const pasados = Number.isFinite(desde) ? (Date.now() - desde) / 86400000 : 0;
    const dias = Math.ceil(pasados) + SOLAPE_DIAS;
    return { dias: Math.max(DIAS_MINIMOS, dias), primera: false };
  }

  function consulta() {
    const remitentes = Store.remitentes();
    const de = '(' + remitentes.map((r) => 'from:' + r).join(' OR ') + ')';
    return de + ' newer_than:' + ventanaDeRevision().dias + 'd';
  }

  /* Revisa el correo y deja en la bandeja lo que reconozca.

     opciones.alAvanzar(hechos, total) se llama en cada correo, para la barra.
     opciones.silencioso no abre ninguna ventana de Google: si el permiso no se
     puede renovar sin preguntar, falla y ya está. Es lo que hace falta en la
     revisión automática, donde no ha habido ningún toque del usuario. */
  function revisar(opciones) {
    const op = opciones || {};
    const alAvanzar = op.alAvanzar;
    const g = Store.gmail();
    const primeraVez = !g.autorizado;

    if (op.silencioso && primeraVez) {
      return Promise.reject(new Error('Todavía no has dado permiso a Google.'));
    }

    /* Detrás de esto hay un toque del usuario, así que sí se puede abrir la
       ventana de Google. Importa más de lo que parece: el permiso que Google da
       a una app en modo de pruebas CADUCA cada pocos días, y cuando eso pasa la
       renovación callada deja de funcionar para siempre.

       Antes se miraba solo si era la primera vez (`autorizado`), que se guarda
       para siempre en cuanto se da el permiso una vez. Resultado: pasados unos
       días la app no podía volver a pedirlo NUNCA, ni con el botón, y se
       quedaba muda sin traer nada. Ahora se intenta primero en silencio —que es
       lo normal y no molesta— y, si Google dice que hace falta pasar por la
       ventana, se pasa. */
    const puedeAbrirVentana = !op.silencioso;

    return pedirPermiso((primeraVez && puedeAbrirVentana) ? 'interactivo' : 'silencioso')
      .catch((err) => {
        if (!puedeAbrirVentana || !err.deGoogle) throw err;
        return pedirPermiso('interactivo');
      })
      .then(() => api('/messages?maxResults=' + MAXIMO_CORREOS + '&q=' + encodeURIComponent(consulta())))
      .then((lista) => {
        const ids = lista.messages || [];
        /* `deHoy` se cuenta para poder distinguir tres cosas que desde fuera se
           ven igual («no aparece la compra de hoy») y se arreglan de formas
           distintas:

           - 0 correos de hoy → el correo no está llegando a la búsqueda. El
             banco escribe desde otra dirección, o hay un filtro en Gmail.
           - varios de hoy y varios sin reconocer → es el lector, que no entiende
             ese formato. Se ve cuál en la lista de abajo y se arregla.
           - varios de hoy y todos «ya estaban» → se están descartando como
             repetidos sin serlo. */
        const cuenta = { total: ids.length, deHoy: 0, nuevos: 0, repetidos: 0, noReconocidos: 0 };

        // De uno en uno a propósito: lanzar cien peticiones a la vez hace que
        // Google devuelva errores de "demasiadas peticiones".
        return ids.reduce((cadena, item, i) => cadena.then(() => {
          if (alAvanzar) alAvanzar(i + 1, ids.length);
          return api('/messages/' + item.id + '?format=full').then((mensaje) => {
            if (fechaDelCorreo(mensaje) === D.hoy()) cuenta.deHoy++;
            const cuerpo = cuerpoDe(mensaje.payload);
            const datos = Bancos.leer({
              de: cabecera(mensaje.payload, 'From'),
              asunto: cabecera(mensaje.payload, 'Subject'),
              cuerpo: cuerpo.cuerpo,
              esHtml: cuerpo.esHtml,
              fechaCorreo: fechaDelCorreo(mensaje)
            });
            if (!datos) {
              cuenta.noReconocidos++;
              // Se guarda lo justo para poder mirarlo después. Sin esto, la
              // revisión decía «3 sin reconocer» y no había forma de saber
              // cuáles eran ni de apuntarlos a mano.
              Store.addNoReconocido({
                id: item.id,
                hilo: mensaje.threadId || item.threadId || '',
                de: cabecera(mensaje.payload, 'From'),
                asunto: cabecera(mensaje.payload, 'Subject'),
                fecha: fechaDelCorreo(mensaje),
                resumen: String(mensaje.snippet || '').slice(0, 300)
              });
              return;
            }
            datos.mensajeId = item.id;
            if (Store.addPendiente(datos)) cuenta.nuevos++; else cuenta.repetidos++;
          });
        }), Promise.resolve()).then(() => {
          Store.setGmail({ ultimaRevision: new Date().toISOString(), ultimoFallo: null });
          return cuenta;
        });
      });
  }

  /* ---------- la bandeja ----------------------------------------------------- */

  let ultimoResumen = null;
  let revisando = false;

  function estadoDeRevision() { return { revisando: revisando, resumen: ultimoResumen }; }

  /* La revisión de siempre: la que lanza el botón. Va a fondo —los 30 días— y
     sí puede abrir la ventana de Google, porque viene de un toque. */
  function lanzarRevision(despues) {
    if (revisando) return;
    revisando = true;
    ultimoResumen = { texto: 'Conectando con Gmail…', error: false };
    App.render();

    revisar({
      alAvanzar: (hechos, total) => {
        ultimoResumen = { texto: 'Leyendo correo ' + hechos + ' de ' + total + '…', error: false };
        const aviso = document.querySelector('.revision-estado');
        if (aviso) aviso.textContent = ultimoResumen.texto;
      }
    }).then((cuenta) => {
      revisando = false;
      ultimoResumen = { texto: resumenLegible(cuenta), error: false };
      if (despues) despues();
      App.render();
    }).catch((err) => {
      revisando = false;
      ultimoResumen = { texto: err.message, error: true };
      Store.setGmail({ ultimoFallo: err.message });
      App.render();
    });
  }

  /* ---------- revisar sola al abrir la app ---------------------------------- */

  const HORAS_DE_ESPERA = 6;

  /* ¿Toca revisar ahora? Separado de la revisión en sí para poder comprobarlo
     sin tener que hablar con Google. */
  function tocaRevisar(ahora) {
    const g = Store.gmail();
    if (!g.clientId) return { toca: false, motivo: 'sin identificador de Google' };
    if (!g.autorizado) return { toca: false, motivo: 'todavía no se ha dado el permiso' };

    const modo = g.revisarAlAbrir || 'cada6h';
    if (modo === 'nunca') return { toca: false, motivo: 'apagado en Ajustes' };
    if (modo === 'siempre') return { toca: true, motivo: 'cada vez que se abre' };

    if (!g.ultimaRevision) return { toca: true, motivo: 'nunca se ha revisado' };
    const pasadas = ((ahora || Date.now()) - new Date(g.ultimaRevision).getTime()) / 3600000;
    if (pasadas >= HORAS_DE_ESPERA) return { toca: true, motivo: 'han pasado ' + Math.floor(pasadas) + ' h' };
    return { toca: false, motivo: 'se revisó hace menos de ' + HORAS_DE_ESPERA + ' h' };
  }

  /* Se llama al arrancar la app. Es deliberadamente MUDA:

     - no abre ninguna ventana de Google (no ha habido ningún toque del
       usuario, así que el navegador la bloquearía de todos modos);
     - si falla, no interrumpe con ningún aviso: se guarda el motivo y se ve en
       Ajustes y en la bandeja, donde está el botón para hacerlo a mano;
     - solo redibuja la pantalla si de verdad encontró algo, para no dar un
       salto delante de las narices de quien está leyendo. */
  function revisionAutomatica() {
    if (revisando) return Promise.resolve(null);
    const decision = tocaRevisar();
    if (!decision.toca) return Promise.resolve(null);

    revisando = true;
    return revisar({ silencioso: true })
      .then((cuenta) => {
        revisando = false;
        ultimoResumen = { texto: resumenLegible(cuenta), error: false };
        if (cuenta.nuevos) App.render();
        return cuenta;
      })
      .catch((err) => {
        revisando = false;
        Store.setGmail({ ultimoFallo: err.message });
        console.warn('La revisión automática del correo no salió:', err.message);
        return null;
      });
  }

  function resumenLegible(c) {
    if (!c.total) {
      return 'No ha aparecido ningún correo de los bancos de la lista en los últimos ' +
        ventanaDeRevision().dias + ' días.';
    }
    const partes = [];
    partes.push(c.nuevos ? c.nuevos + (c.nuevos === 1 ? ' gasto nuevo' : ' gastos nuevos') : 'ningún gasto nuevo');
    if (c.repetidos) partes.push(c.repetidos + ' ya estaban');
    if (c.noReconocidos) partes.push(c.noReconocidos + ' sin reconocer');

    // Cuántos eran de hoy: es el dato que dice si el problema está en que el
    // correo no llega o en que no se sabe leer.
    const hoy = c.deHoy === 0 ? 'ninguno de hoy'
      : (c.deHoy === 1 ? '1 de hoy' : c.deHoy + ' de hoy');

    return 'Revisados ' + c.total + ' correos (' + hoy + '): ' + partes.join(', ') + '.';
  }

  function bandeja() {
    const lista = Store.pendientes().slice().sort((a, b) =>
      (b.fecha + (b.hora || '')).localeCompare(a.fecha + (a.hora || '')));
    const presupuestos = Store.presupuestos();

    podarBorradores(lista);

    return el('div', [
      Views.helpers.volver('#/resumen', 'Resumen'),
      Views.helpers.header('Gastos detectados en el correo',
        lista.length ? lista.length + (lista.length === 1 ? ' esperando' : ' esperando') : 'Nada esperando'),

      barraDeRevision(),

      !presupuestos.length ? Views.helpers.vacio('Antes hace falta un presupuesto',
        'Los gastos detectados tienen que ir a algún sitio.',
        el('a.btn.btn-primary', { href: '#/presupuesto-nuevo', text: 'Crear un presupuesto' })) : null,

      !lista.length && presupuestos.length ? Views.helpers.vacio('La bandeja está vacía',
        'Cuando revises el correo, las compras que reconozca aparecerán aquí para que las confirmes.') : null,

      lista.length && presupuestos.length ? el('div.pendientes', lista.map(
        (p) => tarjetaPendiente(p, presupuestos))) : null,

      lista.length > 1 ? el('button.btn.btn-danger.btn-block', {
        type: 'button', text: 'Descartar los ' + lista.length,
        onclick: () => {
          if (!confirm('Se descartarán los ' + lista.length + ' gastos de la bandeja. No se apuntará ninguno.')) return;
          Store.pendientes().slice().forEach((p) => Store.cerrarPendiente(p.id));
          App.render();
        }
      }) : null,

      sinReconocer(presupuestos)
    ]);
  }

  /* Los correos que la app no supo leer.

     Van en un desplegable cerrado y al final: la mayoría de las veces no son
     compras —son el extracto del mes, un aviso de seguridad, una promoción— y
     no hay nada que hacer con ellos. Pero cuando sí lo son, aquí está la
     salida: apuntarlo a mano con la fecha ya puesta, o abrirlo en Gmail para
     leerlo entero. */
  function sinReconocer(presupuestos) {
    const lista = Store.noReconocidos().slice().sort((a, b) => b.fecha.localeCompare(a.fecha));
    if (!lista.length) return null;

    return el('details.compartir', [
      el('summary', {
        text: '✉  ' + lista.length + (lista.length === 1
          ? ' correo que no se pudo leer' : ' correos que no se pudieron leer')
      }),
      el('div.compartir-body', [
        el('p.muted', {
          text: 'Casi siempre no son compras: extractos, avisos de seguridad, promociones. ' +
            'Si alguno sí lo es, apúntalo a mano desde aquí y dime el asunto, que puedo ' +
            'enseñarle a la app a leer ese formato.'
        }),
        el('div.norecon', lista.map((n) => tarjetaSinReconocer(n, presupuestos)))
      ])
    ]);
  }

  function tarjetaSinReconocer(n, presupuestos) {
    return el('article.card.norecon-item', [
      el('div.pendiente-head', [
        el('span.banco-chip', { text: remitenteCorto(n.de) }),
        el('span.ref', { text: D.fechaMedia(n.fecha) })
      ]),
      el('strong.norecon-asunto', { text: n.asunto || '(sin asunto)' }),
      n.resumen ? el('p.norecon-resumen', { text: n.resumen }) : null,
      el('div.form-actions', [
        el('button.btn', {
          type: 'button', text: 'No es un gasto',
          onclick: () => { Store.cerrarNoReconocido(n.id); App.render(); }
        }),
        presupuestos.length ? el('button.btn.btn-primary', {
          type: 'button', text: 'Apuntarlo a mano',
          onclick: () => {
            // Se le pasa al formulario lo poco que se sabe seguro: la fecha del
            // correo y de dónde viene. El importe hay que leerlo y escribirlo.
            Views.sembrarGasto({
              fecha: n.fecha,
              nota: remitenteCorto(n.de),
              origenCorreo: n.id
            });
            location.hash = '#/nuevo';
          }
        }) : null
      ]),
      n.hilo ? el('a.link-soft', {
        href: 'https://mail.google.com/mail/u/0/#all/' + n.hilo,
        target: '_blank', rel: 'noopener noreferrer',
        text: 'Abrir el correo en Gmail ↗'
      }) : null
    ]);
  }

  /* «BAC Credomatic <notificacion@baccredomatic.cr>» → «BAC Credomatic».
     Y si viene sin nombre, el dominio, que ya dice de quién es. */
  function remitenteCorto(de) {
    const s = String(de || '').trim();
    const conNombre = s.match(/^\s*"?([^"<]+?)"?\s*</);
    if (conNombre && conNombre[1].trim()) return conNombre[1].trim();
    const correo = s.match(/@([^>\s]+)/);
    return correo ? correo[1] : (s || 'Correo del banco');
  }

  function barraDeRevision() {
    const g = Store.gmail();
    return el('section.card', [
      el('button.btn.btn-primary.btn-block', {
        type: 'button',
        disabled: revisando,
        text: revisando ? 'Revisando…' : 'Revisar el correo ahora',
        onclick: () => lanzarRevision()
      }),
      ultimoResumen ? el('p.revision-estado', {
        class: 'revision-estado' + (ultimoResumen.error ? ' is-error' : ''),
        text: ultimoResumen.texto
      }) : null,
      g.ultimaRevision ? el('p.hint', {
        text: 'Última revisión: ' + cuandoFue(g.ultimaRevision) + ' · ' + textoDeVentana() +
          (g.revisarAlAbrir === 'nunca' ? '' : ' · también revisa sola al abrir la app')
      }) : el('p.hint', {
        text: 'La primera vez se traen los últimos ' + ventanaDeRevision().dias +
          ' días. Solo se leen los correos de los bancos de la lista, y solo para leerlos.'
      }),

      /* Si la revisión automática falló, aquí es donde se entera uno: no
         interrumpe, pero tampoco se queda callada para siempre.

         Salvo que el aviso de arriba ya esté diciendo lo mismo, que es lo normal
         mientras la causa siga ahí: las dos revisiones chocan con ella y guardan
         el mismo texto. Repetido entero y en rojo parecen DOS problemas, y con
         los mensajes largos llena media pantalla. */
      g.ultimoFallo && !revisando && !yaEstaDicho(g.ultimoFallo)
        ? el('p.revision-estado.is-error', {
          text: 'La última revisión automática no salió: ' + g.ultimoFallo +
            ' Prueba con el botón de arriba.'
        }) : null
    ]);
  }

  /* ¿El aviso de arriba ya está contando este mismo fallo? */
  function yaEstaDicho(fallo) {
    return !!ultimoResumen && ultimoResumen.error &&
      String(ultimoResumen.texto).indexOf(fallo) >= 0;
  }

  /* Cuánto va a mirar la próxima revisión. Se dice en la bandeja porque si no
     no hay forma de saberlo, y explica que una revisión traiga «0 correos»
     estando el buzón lleno de correos viejos del banco. */
  function textoDeVentana() {
    const v = ventanaDeRevision();
    if (v.dias === DIAS_MINIMOS) return 'mira los últimos ' + DIAS_MINIMOS + ' días';
    return 'mira los últimos ' + v.dias + ' días, por el tiempo que llevaba sin revisar';
  }

  function cuandoFue(iso) {
    const d = new Date(iso);
    const dia = D.aIso(d);
    const hora = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (dia === D.hoy()) return 'hoy a las ' + hora;
    if (dia === D.sumarDias(D.hoy(), -1)) return 'ayer a las ' + hora;
    return D.fechaMedia(dia) + ' a las ' + hora;
  }

  /* ---------- lo que se lleva tocado en cada aviso, sin perderlo -------------

     Apuntar o descartar un aviso redibuja la bandeja entera, y hasta ahora eso
     se llevaba por delante lo que estuviera a medias en TODAS las demás
     tarjetas: el comercio corregido a mano, el importe, el presupuesto elegido
     y —desde que existe— si el movimiento era un gasto fijo o un imprevisto.
     Con cinco avisos en la bandeja, dejar dos preparados y confirmar el tercero
     obligaba a rehacer los otros dos.

     Por eso el borrador de cada aviso vive aquí fuera, guardado por su `id`, y
     no dentro de la tarjeta, que se construye de nuevo en cada redibujado. */
  let borradores = {};

  /* El presupuesto que se ofrece de entrada en un aviso, por este orden:

     1. El que traiga el propio aviso.
     2. El de su TARJETA, si está registrada y tiene uno (el de la adicional o,
        si no tiene, el de la titular). Es lo que se pidió: la compra de la
        tarjeta de la casa se propone en la casa sin tocar nada. Va por delante
        del recordado porque es un dato de esa compra, no de la anterior.
     3. El último que se usó, como siempre.

     Es sólo lo que se ofrece: nada se apunta sin pulsar Apuntar (§7). */
  function presupuestoPropuesto(p) {
    const deTarjeta = Store.presupuestoDeTarjeta(p.banco, p.tarjeta);
    return p.presupuestoId ||
      (deTarjeta !== Store.SOLO_TARJETA ? deTarjeta : null) ||
      Store.gmail().presupuestoPorDefecto;
  }

  /* Si la tarjeta (o la adicional) está puesta como «solo tarjeta», la compra
     se propone así: sin presupuesto. El presupuesto de arriba se sigue
     calculando, porque es el que queda marcado si se cambia a «Compra». */
  function propuestaSoloTarjeta(p) {
    return !p.presupuestoId && !!p.tarjeta &&
      Store.presupuestoDeTarjeta(p.banco, p.tarjeta) === Store.SOLO_TARJETA;
  }

  /* «****1234», y si es de una tarjeta registrada, su nombre y el de la
     adicional: «****1234 · Visa Oro (Ana)». */
  function textoDeTarjeta(p) {
    if (!p.tarjeta) return '';
    const quien = Store.identificarTarjeta(p.banco, p.tarjeta);
    if (!quien) return '****' + p.tarjeta;
    const nombre = quien.tarjeta.nombre || 'tarjeta registrada';
    const adicional = quien.adicional ? ' (' + (quien.adicional.nombre || 'adicional') + ')' : '';
    return '****' + p.tarjeta + ' · ' + nombre + adicional;
  }

  function borradorDe(p, presupuestos) {
    if (!borradores[p.id]) {
      borradores[p.id] = {
        comercio: p.comercio,
        monto: String(p.monto),
        /* Una lista, no uno solo: la misma cena puede salir de la quincena y
           además contar contra el viaje. Es lo que ya hacía el formulario de
           apuntar a mano, y no había motivo para que el correo fuera más
           pobre. */
        presupuestos: [presupuestoPropuesto(p)],
        modo: 'completo',
        repartos: {},
        categoria: p.categoria || 'otros',
        // 'compra' apunta un gasto normal; 'fijos' y 'otros' lo meten en las
        // dos cajas del periodo, que son las que NO cuentan como compra.
        // 'tarjeta' la apunta sin presupuesto: sólo cuenta en su tarjeta.
        destino: propuestaSoloTarjeta(p) ? 'tarjeta' : 'compra',
        /* Un aviso que nadie ha tocado sigue al presupuesto que se recordó del
           último que se apuntó: es lo que hace que, tras mandar uno a la
           tarjeta de crédito, los demás se ofrezcan solos ahí sin ir de uno en
           uno. En cuanto se toca CUALQUIER cosa de la tarjeta deja de seguirlo,
           porque entonces ya es una tarjeta preparada a mano y moverle el
           presupuesto por detrás sería cambiarla sin avisar. */
        tocado: false
      };
    }

    const b = borradores[p.id];
    if (!b.tocado) {
      b.presupuestos = [presupuestoPropuesto(p)];
      b.destino = propuestaSoloTarjeta(p) ? 'tarjeta' : 'compra';
    }

    // Alguno puede haberse archivado desde entonces. Se quitan los que ya no
    // están, y si no queda ninguno se cae al primero: sin esto el gasto se
    // apuntaría a un presupuesto que ni siquiera se ve.
    const vivos = presupuestos.map((x) => x.id);
    b.presupuestos = b.presupuestos.filter((id) => vivos.indexOf(id) >= 0);
    if (!b.presupuestos.length) b.presupuestos = [presupuestos[0].id];
    return b;
  }

  /* Los avisos apuntados y descartados ya no vuelven, así que sus borradores
     tampoco tienen por qué quedarse. Se poda al pintar la bandeja, que es
     cuando se sabe cuáles siguen vivos. */
  function podarBorradores(lista) {
    const vivos = {};
    lista.forEach((p) => { if (borradores[p.id]) vivos[p.id] = borradores[p.id]; });
    borradores = vivos;
  }

  function tarjetaPendiente(p, presupuestos) {
    const cambios = borradorDe(p, presupuestos);

    /* Sin títulos encima de cada campo (se pidió la bandeja más compacta): el
       comercio lleva el texto de ejemplo dentro, el importe lleva delante su
       moneda (₡ o $), y la categoría se reconoce por su emoji. Los títulos
       siguen ahí para el lector de pantalla, en `aria-label`. */
    const inComercio = el('input', {
      type: 'text', value: cambios.comercio, placeholder: 'Comercio', 'aria-label': 'Comercio',
      oninput: (e) => { cambios.comercio = e.target.value; cambios.tocado = true; }
    });

    const inMonto = el('input.in-amount-sm', {
      type: 'text', inputmode: 'decimal', value: cambios.monto,
      'aria-label': 'Importe en ' + (p.moneda === 'USD' ? 'dólares' : 'colones'),
      oninput: (e) => { cambios.monto = e.target.value; cambios.tocado = true; pintarSobrante(); }
    });

    const selCategoria = el('select', {
      'aria-label': 'Categoría',
      onchange: (e) => { cambios.categoria = e.target.value; cambios.tocado = true; }
    }, Store.categorias().map((c) => el('option', {
      value: c.key, selected: c.key === cambios.categoria, text: c.emoji + '  ' + c.nombre
    })));

    /* ---------- de qué tipo es este movimiento --------------------------------

       Un aviso del banco no siempre es una compra. También llega el recibo de
       la luz o el cargo de Netflix, que en la app viven en otro sitio: las dos
       cajas del periodo, «Gastos fijos» y «Otros gastos», que se descuentan del
       presupuesto pero NO cuentan como compra ni salen en «En qué se fue».
       Antes había que descartar el correo y apuntarlo a mano en el presupuesto.

       Se repinta a mano, sin `App.render()`: rehacer la bandeja perdería lo
       tecleado en el comercio y el importe de ÉSTA y de todas las demás
       tarjetas, que guardan sus cambios en memoria hasta que se pulsa Apuntar. */
    /* «Solo tarjeta» sólo cuando el correo trae los dígitos: sin tarjeta, una
       compra sin presupuesto no contaría en ningún sitio. */
    const CAJAS = [
      { valor: 'compra', texto: 'Compra' },
      { valor: 'fijos', texto: 'Gasto fijo' },
      { valor: 'otros', texto: 'Otro gasto' }
    ].concat(p.tarjeta ? [{ valor: 'tarjeta', texto: 'Solo tarjeta' }] : []);

    // Con cuatro opciones van las cuatro en una fila, con letra algo menor
    // (app.css, «bandeja más compacta»).
    const cajaSeg = el('div', { class: CAJAS.length === 4 ? 'caja-cuatro' : '' });
    const cajaPre = el('div');
    const cajaReparto = el('div.repartos');
    const avisoDestino = el('p.hint');
    const sobrante = el('p.conversion');

    /* Sólo las compras pueden ir a varios sitios. Un apunte de «Gastos fijos» o
       de «Otros gastos» vive dentro de UN presupuesto —es una línea de su caja,
       no un gasto con asignaciones—, así que ahí las chapas funcionan como un
       botón de radio: la que se toca sustituye a la anterior. */
    const soloUno = () => cambios.destino !== 'compra';
    const elegidos = () => cambios.presupuestos
      .map((id) => Store.presupuesto(id)).filter(Boolean);

    function pintarChips() {
      D.clear(cajaPre);
      cajaPre.appendChild(el('div.pre-chips', presupuestos.map((x) => {
        const activo = cambios.presupuestos.indexOf(x.id) >= 0;
        return el('button.pre-chip', {
          type: 'button',
          class: 'pre-chip' + (activo ? ' is-active' : ''),
          'aria-pressed': activo ? 'true' : 'false',
          style: activo ? { borderColor: x.color, background: x.color + '22' } : null,
          onclick: () => {
            cambios.tocado = true;
            if (soloUno()) {
              cambios.presupuestos = [x.id];
            } else if (activo) {
              // Nunca dejar el gasto sin ningún presupuesto.
              if (cambios.presupuestos.length === 1) return;
              cambios.presupuestos = cambios.presupuestos.filter((id) => id !== x.id);
            } else {
              cambios.presupuestos = cambios.presupuestos.concat([x.id]);
              if (!cambios.repartos[x.id]) cambios.repartos[x.id] = '';
            }
            pintarDestino();
          }
        }, [
          el('span.pre-chip-marca', { text: activo ? '✓' : '+' }),
          el('span', { text: (x.emoji || '💰') + ' ' + x.nombre }),
          Store.estaActivo(x) ? null : el('span.pre-chip-cerrado', { text: 'cerrado' })
        ]);
      })));
    }

    /* Cuánto falta o cuánto sobra al repartir a mano. Se pinta aparte, sin
       rehacer las filas, porque si no cada tecla del reparto dejaría el campo
       sin foco. Igual que en el formulario de apuntar a mano. */
    function pintarSobrante() {
      const reparte = cambios.destino === 'compra' &&
        cambios.presupuestos.length > 1 && cambios.modo === 'repartido';
      sobrante.hidden = !reparte;
      if (!reparte) return;

      const monto = D.leerImporte(cambios.monto) || 0;
      const suma = cambios.presupuestos
        .reduce((s, id) => s + (D.leerImporte(cambios.repartos[id]) || 0), 0);
      const resto = D.redondear(monto - suma, p.moneda);
      if (Math.abs(resto) < 0.005) {
        sobrante.className = 'conversion is-ok';
        sobrante.textContent = 'Repartido del todo.';
      } else if (resto > 0) {
        sobrante.className = 'conversion';
        sobrante.textContent = 'Falta repartir ' + D.dinero(resto, p.moneda) + '.';
      } else {
        sobrante.className = 'conversion is-error';
        sobrante.textContent = 'Te has pasado ' + D.dinero(Math.abs(resto), p.moneda) + ' del total.';
      }
    }

    function pintarReparto() {
      D.clear(cajaReparto);
      const varios = cambios.destino === 'compra' && cambios.presupuestos.length > 1;
      cajaReparto.hidden = !varios;
      if (!varios) return;

      cajaReparto.appendChild(el('div.field', [
        el('span', { text: '¿Cómo cuenta en cada uno?' }),
        Views.helpers.segmentado([
          { valor: 'completo', texto: 'Completo en cada uno' },
          { valor: 'repartido', texto: 'Repartir el importe' }
        ], cambios.modo, (v) => { cambios.modo = v; cambios.tocado = true; pintarDestino(); })
      ]));

      if (cambios.modo === 'completo') {
        cajaReparto.appendChild(el('p.hint-box', {
          text: 'El importe entero se descuenta de los ' + cambios.presupuestos.length +
            ' presupuestos. En los totales generales sigue contando una sola vez.'
        }));
        return;
      }

      cajaReparto.appendChild(el('p.hint-box', {
        text: 'Di cuánto le toca a cada uno. La suma tiene que dar el importe total.'
      }));
      cajaReparto.appendChild(el('div.reparto-lista', elegidos().map((x) => el('label.reparto-fila', [
        el('span.reparto-nombre', { text: (x.emoji || '💰') + ' ' + x.nombre }),
        el('input.in-amount-sm', {
          type: 'text', inputmode: 'decimal',
          value: cambios.repartos[x.id] || '', placeholder: '0',
          oninput: (e) => {
            cambios.repartos[x.id] = e.target.value;
            cambios.tocado = true;
            pintarSobrante();
          }
        })
      ]))));
      cajaReparto.appendChild(el('button.btn.btn-small', {
        type: 'button', text: 'Repartir a partes iguales',
        onclick: () => {
          const monto = D.leerImporte(cambios.monto) || 0;
          const cuantos = cambios.presupuestos.length;
          const trozo = D.redondear(monto / cuantos, p.moneda);
          cambios.presupuestos.forEach((id, i) => {
            // Al último se le da el resto, para que la suma cuadre exacta.
            cambios.repartos[id] = String(i === cuantos - 1
              ? D.redondear(monto - trozo * (cuantos - 1), p.moneda)
              : trozo);
          });
          cambios.tocado = true;
          pintarDestino();
        }
      }));
    }

    function pintarDestino() {
      const esCompra = cambios.destino === 'compra';
      const esTarjeta = cambios.destino === 'tarjeta';
      // Sin presupuesto no hay nada que elegir: la lista se esconde, pero lo
      // marcado se conserva por si se vuelve a «Compra».
      campoPre.style.display = esTarjeta ? 'none' : '';

      // Al salir de «Compra» sólo puede quedar uno: se conserva el primero, que
      // es el que se estaba mirando arriba del todo.
      if (!esCompra && cambios.presupuestos.length > 1) {
        cambios.presupuestos = [cambios.presupuestos[0]];
      }

      D.clear(cajaSeg);
      cajaSeg.appendChild(Views.helpers.segmentado(CAJAS, cambios.destino, (v) => {
        cambios.destino = v;
        cambios.tocado = true;
        pintarDestino();
      }));

      pintarChips();
      pintarReparto();
      pintarSobrante();

      avisoDestino.hidden = esCompra;
      if (esTarjeta) {
        const quien = Store.identificarTarjeta(p.banco, p.tarjeta);
        avisoDestino.textContent = 'Se apunta sin presupuesto: no descuenta de ninguno, pero ' +
          'cuenta en su tarjeta, en el Resumen y en la búsqueda.' +
          (quien ? '' : ' Esta tarjeta aún no está registrada: regístrala en la pestaña ' +
            'Tarjetas para verla allí.');
      } else if (!esCompra) {
        const pre = elegidos()[0];
        const ciclo = pre ? Store.cicloDe(pre, p.fecha) : null;
        const donde = cambios.destino === 'fijos' ? 'los gastos fijos' : 'los otros gastos';
        // Se dice EN QUÉ PERIODO cae, que sale de la fecha del correo y no de
        // hoy: un aviso de hace tres días puede ir a la quincena pasada. Y que
        // va a uno solo, que es la diferencia con una compra.
        avisoDestino.textContent = 'Se suma a ' + donde +
          (ciclo && ciclo.etiqueta ? ' de ' + ciclo.etiqueta : '') +
          ', en un solo presupuesto. Descuenta del presupuesto, pero no sale en ' +
          'la lista de gastos ni en «En qué se fue».';
      }
    }

    // Las chapas de presupuesto, sin título: el ✓ ya dice de cuál sale.
    const campoPre = el('div', { 'aria-label': '¿De qué presupuestos sale?', role: 'group' }, [cajaPre]);

    pintarDestino();

    return el('article.card.pendiente', [
      el('div.pendiente-head', [
        el('span.banco-chip', { text: p.banco }),
        el('span.ref', {
          text: D.fechaMedia(p.fecha) + (p.hora ? ' · ' + p.hora : '') +
            (p.tarjeta ? ' · ' + textoDeTarjeta(p) : '')
        })
      ]),

      p.aprobada === false ? el('p.date-warning', {
        text: 'Este movimiento no aparece como aprobado en el correo (' + (p.tipo || 'sin tipo') +
          '). Míralo antes de apuntarlo.'
      }) : null,

      el('div.pendiente-linea', [
        inComercio,
        el('label.monto-moneda', [
          el('span.monto-signo', { text: p.moneda === 'USD' ? '$' : '₡', 'aria-hidden': 'true' }),
          inMonto
        ])
      ]),

      cajaSeg,

      campoPre,
      cajaReparto,
      sobrante,
      avisoDestino,

      // La categoría vale para los tres destinos: en las cajas del periodo es
      // una etiqueta —no cuenta en «En qué se fue» ni gasta tope—, pero es la
      // que pone el emoji en la tarjeta y evita perder lo que el correo ya
      // había adivinado.
      selCategoria,

      el('div.form-actions', [
        el('button.btn', {
          type: 'button', text: 'Descartar',
          onclick: () => {
            Store.cerrarPendiente(p.id);
            App.render();
          }
        }),
        el('button.btn.btn-primary', {
          type: 'button', text: 'Apuntar',
          onclick: () => apuntar(p, cambios)
        })
      ])
    ]);
  }

  function apuntar(p, cambios) {
    const monto = D.leerImporte(cambios.monto);
    if (monto === null || monto <= 0) { alert('El importe no se entiende.'); return; }

    const soloTarjeta = cambios.destino === 'tarjeta' && !!p.tarjeta;

    if (cambios.destino === 'compra' || soloTarjeta) {
      const asignaciones = soloTarjeta ? [] : repartoDelGasto(p, cambios, monto);
      if (!asignaciones) return;

      Store.addGasto({
        asignaciones: asignaciones,
        soloTarjeta: soloTarjeta,
        monto: monto,
        moneda: p.moneda,
        categoria: cambios.categoria,
        comercio: (cambios.comercio || '').trim(),
        nota: p.banco + (p.tarjeta ? ' ****' + p.tarjeta : ''),
        fecha: p.fecha,
        // La hora venía leída del correo desde el principio y se enseñaba en esta
        // misma bandeja, pero se perdía justo aquí, al apuntar el gasto. Es la
        // buena de verdad: la del banco, no la de cuando se revisó el correo.
        hora: p.hora || '',
        origen: 'gmail',
        /* Con qué se pagó, como dato aparte y no sólo en la nota: la nota se
           puede reescribir a mano, y entonces la compra dejaría de sumarse en
           su tarjeta sin que nada lo dijera. Se guarda el banco y los dígitos
           del correo, no la tarjeta registrada: así una tarjeta que se dé de
           alta más tarde también la reconoce (store.js, «tarjetas»). */
        tarjeta: p.tarjeta ? { banco: p.banco, ultimos4: p.tarjeta } : null
      });
    } else if (!apuntarEnLaCaja(p, cambios, monto)) {
      return;
    }

    // Se recuerda el primero: lo normal es que el siguiente vaya al mismo, y
    // así no hay que tocarlo en cada tarjeta. Una «solo tarjeta» no eligió
    // presupuesto, así que no cambia el recordado.
    if (!soloTarjeta) Store.setGmail({ presupuestoPorDefecto: cambios.presupuestos[0] });
    Store.cerrarPendiente(p.id);
    App.render();
  }

  /* Cuánto le toca a cada presupuesto. Con uno solo, o en «completo», el
     importe entero a cada uno —el mismo gasto tiene que aparecer en los dos
     sitios, y en los totales generales sigue contando una vez—. Repartido a
     mano, la suma tiene que cuadrar con el total, o se guardarían colones que
     no están en ningún sitio.

     Devuelve null cuando no cuadra: quien llama ya no apunta nada. Es la misma
     cuenta que hace `guardarGasto` en el formulario de apuntar a mano. */
  function repartoDelGasto(p, cambios, monto) {
    if (cambios.presupuestos.length === 1 || cambios.modo === 'completo') {
      return cambios.presupuestos.map((id) => ({ presupuestoId: id, monto: monto }));
    }

    const asignaciones = cambios.presupuestos.map((id) => ({
      presupuestoId: id, monto: D.leerImporte(cambios.repartos[id]) || 0
    }));
    const resto = D.redondear(
      monto - asignaciones.reduce((s, a) => s + a.monto, 0), p.moneda);

    if (Math.abs(resto) >= 0.005) {
      alert(resto > 0
        ? 'Falta repartir ' + D.dinero(resto, p.moneda) + '. La suma tiene que dar el importe total.'
        : 'El reparto se pasa ' + D.dinero(Math.abs(resto), p.moneda) + ' del importe total.');
      return null;
    }
    return asignaciones;
  }

  /* Mete el movimiento en una de las dos cajas del periodo en vez de apuntarlo
     como compra. Se lleva casi todo: nombre, importe, moneda, categoría, fecha
     y la misma nota del banco que llevaría siendo compra. Lo único que se queda
     por el camino es la hora, porque un apunte pertenece a un PERIODO, no a un
     instante, y no hay dónde enseñarla.

     Va a UN presupuesto, no a varios: un apunte es una línea dentro de la caja
     de su presupuesto, no un gasto con asignaciones repartibles. Por eso las
     chapas se comportan como un botón de radio en cuanto se sale de «Compra».

     El periodo sale de la FECHA DEL CORREO, no de hoy, que es lo que hace que
     un aviso de hace tres días caiga en la quincena que le toca.

     El tipo de cambio no se pone aquí: lo estampa `setApuntes`, que es la única
     puerta de escritura de las cajas. Y los apuntes que ya estaban se vuelven a
     guardar tal cual, con el suyo, así que ninguno se reescribe. */
  function apuntarEnLaCaja(p, cambios, monto) {
    const pre = Store.presupuesto(cambios.presupuestos[0]);
    const ciclo = pre ? Store.cicloDe(pre, p.fecha) : null;
    const guardado = pre && Store.setApuntes(pre.id, ciclo, cambios.destino,
      Store.apuntesDe(pre, ciclo, cambios.destino).concat([{
        nombre: (cambios.comercio || '').trim(),
        monto: monto,
        moneda: p.moneda,
        categoria: cambios.categoria || '',
        nota: p.banco + (p.tarjeta ? ' ****' + p.tarjeta : ''),
        // La del correo, que es el día en que el banco cobró.
        fecha: p.fecha
      }]));

    if (!guardado) {
      alert('No se pudo apuntar en «' + (pre ? pre.nombre : 'ese presupuesto') +
        '»: esa fecha no cae en ningún periodo suyo.');
      return false;
    }
    return true;
  }

  global.Gmail = {
    bandeja, revisar, lanzarRevision, revisionAutomatica, tocaRevisar,
    desconectar, hayPermiso, estadoDeRevision, barraDeRevision, cuandoFue,
    consulta, ventanaDeRevision, HORAS_DE_ESPERA, DIAS_MINIMOS, PERMISO
  };

})(window);
