import { createRouter, createWebHistory } from 'vue-router';
import { PREVIEW_ONLY } from '../constants.js';

const home = { path: '/', name: 'home', component: () => import('../views/FireworkView.vue') };
// static preview: only the firework; every other address goes back to it
const routes = PREVIEW_ONLY ? [home, { path: '/:pathMatch(.*)*', redirect: '/' }] : [
  home,
  { path: '/submit', name: 'submit', component: () => import('../views/SubmitView.vue') },
  // hidden wish manager — not linked from the menu, password protected
  { path: '/admin', name: 'admin', component: () => import('../views/AdminView.vue') },
  { path: '/:pathMatch(.*)*', redirect: '/' },
];

export default createRouter({
  history: createWebHistory(),
  routes,
});
