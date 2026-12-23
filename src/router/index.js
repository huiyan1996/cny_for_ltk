import { createRouter, createWebHistory } from 'vue-router';

const routes = [
  { path: '/', name: 'home', component: () => import('../views/FireworkView.vue') },
  { path: '/submit', name: 'submit', component: () => import('../views/SubmitView.vue') },
  // hidden wish manager — not linked from the menu, password protected
  { path: '/admin', name: 'admin', component: () => import('../views/AdminView.vue') },
  { path: '/:pathMatch(.*)*', redirect: '/' },
];

export default createRouter({
  history: createWebHistory(),
  routes,
});
