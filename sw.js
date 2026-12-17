/* ---------------------------------------------------------------------------
   sw.js — Modo sin conexión.

   IMPORTANTE: al tocar cualquier archivo de la app hay que subir VERSION, o
   los teléfonos seguirán abriendo la copia guardada de la versión anterior.
--------------------------------------------------------------------------- */

const VERSION = 'controlgastos-v39';

const FILES = [
  './',
  './index.html',
  './guia.html',
  './app.css',
  './manifest.webmanifest',
  './js/dom.js',
  './js/store.js',
  './js/bancos.js',
  './js/charts.js',
  './js/views.js',
  './js/dashboard.js',
  './js/buscar.js',
  './js/tarjetas.js',
  './js/gmail.js',
  './js/app.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

/* `cache: 'reload'` obliga a ir a la red de verdad, saltándose lo que el
   navegador tenga guardado por su cuenta.

   Sin esto la versión nueva se instalaba VACÍA DE CONTENIDO NUEVO: GitHub Pages
   manda los archivos con «guárdalos 10 minutos», así que un `addAll` normal los
   pedía y el navegador los servía de su propia caché —los VIEJOS— sin llegar a
   salir a internet. La caja nueva quedaba con la etiqueta nueva y el código de
   antes: Ajustes decía la versión nueva y la app seguía comportándose igual, que
   es lo peor de los dos mundos porque parece que el cambio no se subió. */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n !== VERSION).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

/* Primero la red, y si no hay, la copia guardada. Así una versión nueva se ve
   en cuanto hay conexión, sin dejar de funcionar en el avión. */
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  if (!event.request.url.startsWith(self.location.origin)) return;

  event.respondWith(
    fetch(event.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(VERSION).then((cache) => cache.put(event.request, copy));
        return res;
      })
      .catch(() => caches.match(event.request).then((hit) => hit || caches.match('./index.html')))
  );
});
