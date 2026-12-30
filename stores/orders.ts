import type { Order } from '@/types'
import { defineStore } from 'pinia'

export const useOrdersStore = defineStore('orders', {
  state: () => ({
    orders: [] as Order[],
    acknowledgedOrderIds: new Set<string>(),
    /** When each order last changed through the live connection (ms), so a slower reload never undoes it. */
    liveAt: new Map<string, number>(),
  }),
  getters: {
    /** New orders nobody has looked at yet, the one that has waited longest first. */
    unacknowledgedPending(state): Order[] {
      return state.orders
        .filter((o) => o.status === 'PENDING' && !state.acknowledgedOrderIds.has(o.id))
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    },
    unacknowledgedPendingCount(): number {
      return this.unacknowledgedPending.length
    },
    /** Orders waiting to be accepted: the chime rings until there is none. */
    pendingCount(state): number {
      return state.orders.filter((o) => o.status === 'PENDING').length
    },
  },
  actions: {
    setOrders(orders: Order[]) {
      this.orders = orders
      // Only an order still waiting for an answer is news to whoever opens the board.
      orders.forEach((o) => {
        if (o.status !== 'PENDING') this.acknowledgedOrderIds.add(o.id)
      })
    },
    /**
     * Replaces the list with one asked for at `requestedAt`, after a cut in the live connection. What arrived live since
     * then may be newer than the reload, so it is kept.
     */
    reloadOrders(orders: Order[], requestedAt: number) {
      const live = new Map(
        this.orders
          .filter((o) => (this.liveAt.get(o.id) ?? 0) >= requestedAt)
          .map((o) => [o.id, o]),
      )
      const loadedIds = new Set(orders.map((o) => o.id))
      this.setOrders([
        ...[...live.values()].filter((o) => !loadedIds.has(o.id)),
        ...orders.map((o) => live.get(o.id) ?? o),
      ])
    },
    updateOrder(order: Partial<Order>) {
      const index = this.orders.findIndex((o) => o.id === order.id)
      if (index !== -1) {
        this.liveAt.set(this.orders[index]!.id, Date.now())
        this.orders[index] = { ...this.orders[index]!, ...order } as Order
      }
    },
    addOrder(order: Order) {
      this.liveAt.set(order.id, Date.now())
      // Already there when a reload brought it first
      if (this.orders.some((o) => o.id === order.id)) {
        this.updateOrder(order)
        return
      }
      // Prepend to array, NOT acknowledged (new from subscription)
      this.orders.unshift(order)
    },
    acknowledgeOrder(orderId: string) {
      this.acknowledgedOrderIds.add(orderId)
    },
  },
})
