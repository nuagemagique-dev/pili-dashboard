import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import { listenTo } from '@/lib/live'
import { loadMe, me, slug } from '@/lib/session'

const shop: RouteRecordRaw[] = [
  { path: '', name: 'home', component: () => import('@/views/shop/Home.vue') },
  { path: 'orders', name: 'orders', component: () => import('@/views/shop/Orders.vue') },
  { path: 'orders/:id', name: 'order', component: () => import('@/views/shop/Order.vue') },
  { path: 'menu', name: 'menu', component: () => import('@/views/shop/Menu.vue') },
  { path: 'menu/:id', name: 'product', component: () => import('@/views/shop/Product.vue') },
  { path: 'numbers', name: 'numbers', component: () => import('@/views/shop/Numbers.vue') },
  { path: 'customers', name: 'customers', component: () => import('@/views/shop/Customers.vue') },
  { path: 'coupons', name: 'coupons', component: () => import('@/views/shop/Coupons.vue') },
  { path: 'settings', name: 'settings', component: () => import('@/views/shop/Settings.vue') },
  { path: 'settings/hours', name: 'hours', component: () => import('@/views/shop/Hours.vue') },
  { path: 'settings/days', name: 'days', component: () => import('@/views/shop/SpecialDays.vue') },
  {
    path: 'settings/terminals',
    name: 'terminals',
    component: () => import('@/views/shop/Terminals.vue'),
  },
  { path: 'more', name: 'more', component: () => import('@/views/shop/More.vue') },
]

export const router = createRouter({
  history: createWebHistory(),
  scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
  routes: [
    { path: '/signin', name: 'signin', component: () => import('@/views/SignIn.vue') },
    { path: '/account', name: 'account', component: () => import('@/views/Account.vue') },
    {
      path: '/pili',
      name: 'pili',
      meta: { pili: true },
      component: () => import('@/views/pili/Fleet.vue'),
    },
    {
      path: '/pili/people',
      name: 'people',
      meta: { pili: true },
      component: () => import('@/views/pili/People.vue'),
    },
    {
      path: '/pili/journal',
      name: 'journal',
      meta: { pili: true },
      component: () => import('@/views/pili/Journal.vue'),
    },
    { path: '/r/:slug', children: shop },
    { path: '/', name: 'start', component: () => import('@/views/Start.vue') },
    { path: '/:rest(.*)*', redirect: '/' },
  ],
})

router.beforeEach(async (to) => {
  if (me.value === null) await loadMe()
  const who = me.value
  if (who?.stage !== 'full') {
    return to.name === 'signin'
      ? true
      : { name: 'signin', query: to.path === '/' ? {} : { to: to.fullPath } }
  }
  if (to.name === 'signin') return '/'
  if (to.meta.pili === true && !who.super) return '/'
  if (to.name === 'start') {
    const only = who.restaurants.length === 1 ? who.restaurants[0] : undefined
    if (who.super) return '/pili'
    if (only) return `/r/${only.slug}`
  }
  const wanted = typeof to.params.slug === 'string' ? to.params.slug : ''
  if (wanted !== '' && !who.restaurants.some((r) => r.slug === wanted)) return '/'
  return true
})

router.afterEach((to) => {
  slug.value = typeof to.params.slug === 'string' ? to.params.slug : ''
  listenTo(slug.value)
})
